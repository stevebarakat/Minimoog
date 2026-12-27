import { StrictMode, useEffect } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createMockStore } from "@/test/testHelpers";
import { useSynthStore } from "@/store/synthStore";
import { createModWheelRange, createPitchWheelRange, createMasterTuneRange, createGlideTimeRange } from "@/store/types/synth";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { createBaseOscillator, rangeToMultiplier } from "@/components/OscillatorBank/audio/baseOscillator";
import { useModulationManager } from "../useModulationManager";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));
beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

function setup(signal = vi.fn(() => 1), strict = false) {
  const state = createMockStore({ glideOn: true, glideTime: createGlideTimeRange(10), osc3Control: true, oscillatorModulationOn: true,
    pitchWheel: createPitchWheelRange(75), modWheel: createModWheelRange(100) });
  vi.mocked(useSynthStore).mockImplementation((selector?: (store: typeof state) => unknown) => selector ? selector(state) : state);
  const audio = recordingAudioContext();
  const mixer = audio.context.createGain();
  const { result, rerender, unmount } = renderHook(({ context, mixer }) => {
    const manager = useModulationManager(context), setSignal = manager.setModSignalFunction;
    useEffect(() => setSignal(signal), [setSignal]);
    const config = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
      oscillatorKey, detuneCents: 0, volumeBoost: 1, oscillatorModulation: manager,
      createOscillator: (params: Parameters<typeof createBaseOscillator>[0], target?: AudioNode) =>
        createBaseOscillator(params, () => { throw Error("Standard waveform fixture"); }, target),
    });
    const a = useOscillatorFactory(context, mixer, config("oscillator1"));
    const b = useOscillatorFactory(context, mixer, config("oscillator2"));
    const c = useOscillatorFactory(context, mixer, config("oscillator3"));
    return { voices: [a, b, c], manager };
  }, { initialProps: { context: audio.context, mixer }, wrapper: strict ? StrictMode : undefined });
  return { ...audio, signal, result, unmount,
    advance: (ms: number) => act(() => audio.advance(ms)),
    patch: (patch: Parameters<typeof createMockStore>[0]) => { Object.assign(state, patch); rerender({ context: audio.context, mixer }); },
    replace: (next: typeof audio, nextMixer: GainNode) => rerender({ context: next.context, mixer: nextMixer }),
  };
}

it.each([true, false])("smooths and interrupts depth independently on all lanes (native hold %s)", native => {
  const h = setup(); h.advance(32);
  const nodes = h.result.current.voices.map(voice => voice.getNode()!);
  const depths = h.controlSources.map(source => [...h.edges.get(source)!][0] as GainNode);
  if (!native) for (const gain of depths) Object.defineProperty(gain.gain, "cancelAndHoldAtTime", { value: undefined });
  const bendSchedules = nodes.map(node => [...h.param(node.detune).calls]);
  const frequencySchedules = nodes.map(node => [...h.param(node.frequency).calls]);
  const graph = [...h.graphEvents], calls = h.signal.mock.calls.length;
  h.patch({ modWheel: createModWheelRange(50) });
  for (const depth of depths) {
    const schedule = h.param(depth.gain), now = h.context.currentTime;
    expect(schedule.at(now), "depth edit begins at effective scheduled depth").toBe(150);
    expect(schedule.at(now + .001)).toBeCloseTo(112.5, 10);
    expect(schedule.at(now + .002)).toBeCloseTo(75, 10);
    expect(schedule.at(now + .003)).toBe(37.5);
  }
  h.advance(1);
  const held = depths.map(depth => h.param(depth.gain).at(h.context.currentTime));
  h.patch({ oscillatorModulationOn: false });
  depths.forEach((depth, index) => {
    const schedule = h.param(depth.gain), now = h.context.currentTime;
    expect(schedule.at(now)).toBe(held[index]);
    expect(schedule.at(now + .001)).toBeCloseTo(held[index] * 2 / 3, 10);
    expect(schedule.at(now + .003)).toBe(0);
  });
  expect(h.signal.mock.calls).toHaveLength(calls); // No restarted/immediate sampler.
  h.advance(3);
  nodes.forEach((node, index) => {
    expect(h.computed(node.detune)).toBe(100);
    expect(h.param(node.detune).calls).toEqual(bendSchedules[index]);
    expect(h.param(node.frequency).calls).toEqual(frequencySchedules[index]);
  });
  h.patch({ oscillatorModulationOn: true });
  for (const depth of depths) {
    const now = h.context.currentTime;
    expect(h.param(depth.gain).at(now)).toBe(0);
    expect(h.param(depth.gain).at(now + .001)).toBeCloseTo(12.5, 10);
    expect(h.param(depth.gain).at(now + .003)).toBe(37.5);
  }
  h.advance(3); nodes.forEach(node => expect(h.computed(node.detune)).toBe(137.5));
  expect(h.graphEvents).toEqual(graph); expect(vi.getTimerCount()).toBe(3);
  h.unmount(); expect(vi.getTimerCount()).toBe(0);
});

it("keeps distinct lane samples and cadence through edits and suspension", () => {
  let value = 0;
  const h = setup(vi.fn(() => (++value % 4) / 4));
  expect(h.controlSources).toHaveLength(3); expect(h.oscillators).toHaveLength(3);
  expect(h.controlSources.every(source => h.param(source.offset).at(0) === 0)).toBe(true);
  h.advance(16);
  expect(h.controlSources.map(source => h.param(source.offset).at(h.context.currentTime))).toEqual([.25, .5, .75]);
  const graph = [...h.graphEvents];
  for (let edit = 0; edit < 100; edit++) {
    h.patch({ modWheel: createModWheelRange(edit % 101) });
    act(() => h.result.current.voices.forEach(voice => voice.triggerAttack(edit % 2 ? "A4" : "B4")));
  }
  expect(h.signal).toHaveBeenCalledTimes(3); expect(vi.getTimerCount()).toBe(3);
  expect(h.graphEvents).toEqual(graph); expect(h.gains).toHaveLength(7);
  Object.defineProperty(h.context, "state", { value: "suspended", configurable: true });
  h.advance(64); expect(h.signal).toHaveBeenCalledTimes(3);
  Object.defineProperty(h.context, "state", { value: "running", configurable: true });
  h.advance(16); expect(h.signal).toHaveBeenCalledTimes(6);
  expect(h.graphEvents).toEqual(graph);
});

it.each([false, true])("retires both source types and rejects stale registration after teardown (StrictMode %s)", strict => {
  const h = setup(undefined, strict);
  expect(h.running.size).toBe(3); expect(h.runningControls.size).toBe(3);
  const apply = h.result.current.manager.applyModulation, node = h.result.current.voices[0].getNode()!;
  h.unmount();
  expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0);
  expect([...h.connections.values()].every(targets => targets.size === 0)).toBe(true);
  for (const source of [...h.oscillators, ...h.controlSources]) {
    expect(h.graphEvents.filter(event => event.node === source && event.kind === "start")).toHaveLength(1);
    expect(h.graphEvents.filter(event => event.node === source && event.kind === "stop")).toHaveLength(1);
  }
  const graph = [...h.graphEvents]; apply(node, "oscillator1")();
  expect(h.graphEvents, "stale manager must not allocate").toEqual(graph); expect(vi.getTimerCount()).toBe(0);
});

it("replaces a context without stale voice or control callbacks mutating its replacement", () => {
  const h = setup(), oldVoice = h.result.current.voices[0], oldApply = h.result.current.manager.applyModulation;
  const oldNode = oldVoice.getNode()!, base = createMockStore(), tuning = [3, 5, -2];
  h.patch({ glideOn: false, masterTune: createMasterTuneRange(3),
    oscillator1: { ...base.oscillator1, frequency: 0, range: "8" },
    oscillator2: { ...base.oscillator2, frequency: 2, range: "8" },
    oscillator3: { ...base.oscillator3, frequency: -5, range: "8" } });
  const next = recordingAudioContext(), mixer = next.context.createGain();
  h.replace(next, mixer);
  expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0);
  expect(next.running.size).toBe(3); expect(next.runningControls.size).toBe(3);
  const graph = [...next.graphEvents];
  act(() => oldVoice.triggerAttack("A5")); oldApply(oldNode, "oscillator1")();
  expect(next.graphEvents).toEqual(graph); expect(h.controlSources).toHaveLength(3);
  // Controls were set before the replacement and are never touched again.
  act(() => next.advance(20));
  act(() => h.result.current.voices.forEach(voice => voice.triggerAttack("A4")));
  act(() => next.advance(5));
  next.oscillators.forEach((node, index) => {
    const tuned = 440 * 2 ** (tuning[index] / 12);
    expect(next.computed(node.frequency), "replacement keeps tuning: voice " + (index + 1)).toBeCloseTo(tuned, 8);
    expect(next.computed(node.detune), "replacement keeps bend and modulation: voice " + (index + 1)).toBeCloseTo(100 + 150, 8);
    expect(next.effectivePitch(node)).toBeCloseTo(tuned * 2 ** (250 / 1200), 8);
  });
  h.unmount(); expect(next.runningControls.size).toBe(0); expect(vi.getTimerCount()).toBe(0);
});

it.each([44100, 48000, 96000])("reserves combined bend/modulation headroom after every footage multiplier (%s Hz)", sampleRate => {
  for (const range of ["32", "16", "8", "4", "2", "lo"] as const) {
    const h = recordingAudioContext({ sampleRate });
    const voice = createBaseOscillator({ audioContext: h.context, waveform: "triangle", range }, () => { throw Error("Standard waveform"); });
    voice.start(1e100); voice.setTuning(4); voice.setBend(200);
    const raw = h.context.createConstantSource(), depth = h.context.createGain();
    raw.offset.value = 1; depth.gain.value = 150; raw.connect(depth); depth.connect(voice.getNode()!.detune); raw.start();
    h.advance(5);
    const ceiling = Math.min(22050 * rangeToMultiplier[range], sampleRate / 2 / 2 ** (351 / 1200));
    expect(h.effectivePitch(voice.getNode()!), "combined effective pitch must stay below Nyquist").toBeLessThan(sampleRate / 2);
    expect(h.computed(voice.getNode()!.frequency)).toBeCloseTo(ceiling, 8);
    expect(h.effectivePitch(voice.getNode()!)).toBeCloseTo(ceiling * 2 ** (350 / 1200), 8);
    expect(h.effectivePitch(voice.getNode()!)).toBeLessThan(sampleRate / 2);
    voice.cleanup(); raw.stop(); raw.disconnect(); depth.disconnect();
  }
});


it.each([true, false])("interrupts live tuning and bend from scheduled values without disturbing glide (native hold %s)", native => {
  const h = setup(); h.patch({ oscillatorModulationOn: false, pitchWheel: createPitchWheelRange(50) });
  const nodes = h.result.current.voices.map(voice => voice.getNode()!);
  if (!native) for (const node of nodes) for (const param of [node.frequency, node.detune]) {
    Object.defineProperty(param, "cancelAndHoldAtTime", { value: undefined });
  }
  act(() => h.result.current.voices.forEach(voice => voice.triggerAttack("A4"))); h.advance(5);
  const initial = nodes.map(node => h.effectivePitch(node));
  act(() => h.result.current.voices.forEach(voice => voice.triggerAttack("A5"))); h.advance(500);
  h.patch({ masterTune: createMasterTuneRange(1) }); h.advance(1);
  const held = nodes.map(node => h.effectivePitch(node));
  h.patch({ masterTune: createMasterTuneRange(-1) });
  nodes.forEach((node, index) => expect(h.effectivePitch(node)).toBeCloseTo(held[index], 10));
  h.advance(3);
  nodes.forEach((node, index) => expect(h.effectivePitch(node)).toBeCloseTo(initial[index] * (1 + .504 / 2) * 2 ** (-1 / 12), 10));
  h.advance(1496);
  nodes.forEach((node, index) => expect(h.effectivePitch(node)).toBeCloseTo(initial[index] * 2 * 2 ** (-1 / 12), 10));
  const frequency = nodes.map(node => [...h.param(node.frequency).calls]);
  h.patch({ pitchWheel: createPitchWheelRange(75) }); h.advance(1);
  const bent = nodes.map(node => h.effectivePitch(node));
  h.patch({ pitchWheel: createPitchWheelRange(25) });
  nodes.forEach((node, index) => expect(h.effectivePitch(node)).toBeCloseTo(bent[index], 10));
  h.advance(3);
  nodes.forEach((node, index) => {
    expect(h.effectivePitch(node)).toBeCloseTo(initial[index] * 2 * 2 ** (-1 / 12) * 2 ** (-100 / 1200), 10);
    expect(h.param(node.frequency).calls).toEqual(frequency[index]);
  });
});

it("retunes an interrupted glide from its interruption point and keeps its deadline", () => {
  const h = recordingAudioContext();
  const voice = createBaseOscillator({ audioContext: h.context, waveform: "triangle", range: "8" }, () => { throw Error("Standard waveform"); });
  voice.start(440); h.advance(5);
  const node = voice.getNode()!, semitone = 2 ** (1 / 12);
  voice.setFrequency(880, 2); h.advance(500);
  voice.setFrequency(440, 2); const start = h.context.currentTime;
  const glide = (seconds: number) => 550 - 110 * Math.min(1, seconds / 2);
  h.advance(500); expect(h.effectivePitch(node)).toBeCloseTo(glide(.5), 8);
  voice.setTuning(semitone); expect(h.effectivePitch(node), "tuning edit starts at the sounding pitch").toBeCloseTo(glide(.5), 8);
  for (const seconds of [.503, 1, 1.999, 2, 2.1]) {
    expect(h.effectivePitch(node, start + seconds), "interrupted glide keeps its own origin and deadline").toBeCloseTo(glide(seconds) * semitone, 8);
  }
  voice.cleanup();
});

it.each([NaN, Infinity, -Infinity])("keeps non-finite frequency inputs finite and rejects invalid transition state (%s)", invalid => {
  const h = recordingAudioContext();
  const voice = createBaseOscillator({ audioContext: h.context, waveform: "triangle", range: "8" }, () => { throw Error("Standard waveform"); });
  voice.start(invalid); h.advance(5);
  const frequency = h.param(voice.getNode()!.frequency);
  expect(frequency.at(h.context.currentTime)).toBe(440); // Neutral A4 before the existing footage multiplier.
  const calls = [...frequency.calls];
  expect(() => voice.setTuning(invalid)).toThrow(RangeError);
  expect(() => voice.setFrequency(440, invalid)).toThrow(RangeError);
  expect(frequency.calls).toEqual(calls);
  expect(frequency.calls.every(event => event.value === undefined || Number.isFinite(event.value))).toBe(true);
  voice.cleanup();
});

it("binds modulation sources to mixer-graph lifetime even when the context is reused", () => {
  const h = setup(), oldVoice = h.result.current.voices[0];
  const oldSources = [...h.oscillators, ...h.controlSources], oldCalls = h.signal.mock.calls.length;
  h.replace(h, h.context.createGain());
  expect(h.oscillators).toHaveLength(6); expect(h.controlSources).toHaveLength(6);
  expect(h.running.size).toBe(3); expect(h.runningControls.size).toBe(3);
  for (const source of oldSources) {
    expect(h.connections.get(source)?.size).toBe(0);
    expect(h.graphEvents.filter(event => event.node === source && event.kind === "stop")).toHaveLength(1);
  }
  const graph = [...h.graphEvents]; act(() => oldVoice.triggerAttack("A5"));
  expect(h.graphEvents).toEqual(graph); h.advance(16);
  expect(h.signal.mock.calls).toHaveLength(oldCalls + 3); expect(vi.getTimerCount()).toBe(3);
  h.unmount(); expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0);
});

it("disconnects a partially initialized modulation lane and leaves no sampler", () => {
  const state = createMockStore();
  vi.mocked(useSynthStore).mockImplementation((selector?: (store: typeof state) => unknown) => selector ? selector(state) : state);
  const h = recordingAudioContext(), node = h.context.createOscillator();
  const { result, unmount } = renderHook(() => useModulationManager(h.context));
  vi.mocked(h.context.createGain).mockImplementationOnce(() => { throw new Error("gain initialization failed"); });
  expect(() => result.current.applyModulation(node, "oscillator1")).toThrow("gain initialization failed");
  expect(h.controlSources).toHaveLength(1); expect(h.runningControls.size).toBe(0);
  expect(h.connections.get(h.controlSources[0])?.size).toBe(0); expect(vi.getTimerCount()).toBe(0);
  result.current.cleanupAll(); unmount(); expect(vi.getTimerCount()).toBe(0);
});

it.each(["floor", "ceiling"])("retunes the bounded %s glide endpoints without changing progress or deadline", boundary => {
  const h = recordingAudioContext(), startNote = boundary === "floor" ? 440 * 2 ** ((12 - 69) / 12) : 440;
  const endNote = boundary === "floor" ? 440 : 440 * 2 ** ((127 - 69) / 12), initialTuning = boundary === "floor" ? 1 : 2;
  const voice = createBaseOscillator({ audioContext: h.context, waveform: "triangle", range: "8" }, () => { throw Error("Standard waveform"); });
  voice.start(startNote); voice.setTuning(initialTuning); h.advance(5);
  voice.setFrequency(endNote, 2); const start = h.context.currentTime;
  h.advance(500); const held = h.effectivePitch(voice.getNode()!);
  const tuning = initialTuning * 2 ** (1 / 12), bound = (raw: number) => Math.max(20, Math.min(22050, h.context.sampleRate / 2 / 2 ** (351 / 1200), raw * tuning));
  voice.setTuning(tuning);
  expect(h.effectivePitch(voice.getNode()!)).toBeCloseTo(held, 10);
  for (const elapsed of [.503, 1, 2, 2.1]) {
    const expected = bound(startNote) + (bound(endNote) - bound(startNote)) * Math.min(1, elapsed / 2);
    expect(h.effectivePitch(voice.getNode()!, start + elapsed), "bounded endpoints retain original glide progress").toBeCloseTo(expected, 8);
  }
  voice.cleanup();
});

it("keeps a held floor note clipped during tuning and applies later notes exactly once", () => {
  const h = recordingAudioContext(), low = 440 * 2 ** ((12 - 69) / 12);
  const voice = createBaseOscillator({ audioContext: h.context, waveform: "triangle", range: "8" }, () => { throw Error("Standard waveform"); });
  voice.start(low); h.advance(5); voice.setTuning(2 ** (1 / 12)); h.advance(3);
  expect(h.effectivePitch(voice.getNode()!)).toBeCloseTo(20, 10);
  voice.setTuning(2); h.advance(3); expect(h.effectivePitch(voice.getNode()!)).toBeCloseTo(low * 2, 10);
  voice.setFrequency(440, .003); h.advance(3); expect(h.effectivePitch(voice.getNode()!)).toBeCloseTo(880, 10);
  voice.cleanup();
});
