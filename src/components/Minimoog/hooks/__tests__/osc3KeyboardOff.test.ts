import { useEffect } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { calculateGlideTime, calculateVolume } from "@/utils";
import { createFrequencyRange, createVolumeRange, createGlideTimeRange, createModMixRange, createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { useEnvelopes } from "../useEnvelopes";
import { useModulationManager } from "../useModulationManager";
import { useModulationSources } from "../useModulationSources";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

function setup(sampleRate = 48000, native = true, productionFine = false) {
  const state = createMockStore({ osc3Control: false, glideOn: false, masterTune: createMasterTuneRange(0),
    pitchWheel: createPitchWheelRange(50), oscillatorModulationOn: false, decaySwitchOn: true });
  for (const key of ["oscillator1", "oscillator2", "oscillator3"] as const) {
    state[key] = { ...state[key], range: "8", frequency: createFrequencyRange(0), enabled: true, volume: createVolumeRange(5) };
  }
  vi.mocked(useSynthStore).mockImplementation((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state);
  const audio = recordingAudioContext({ sampleRate, publicationSample: "first" });
  const mixer = audio.context.createGain(), vca = audio.context.createGain();
  vca.gain.value = 0; mixer.connect(vca).connect(audio.context.destination);
  const filter = { triggerAttack: vi.fn(), triggerRelease: vi.fn() };
  const signal = vi.fn(() => 1);
  let ports = { context: audio.context as AudioContext | null, output: mixer as AudioNode | null, gate: vca as GainNode | null };
  const hook = renderHook(({ context, output, gate }) => {
    const manager = useModulationManager(context);
    const { setModSignalFunction } = manager;
    useEffect(() => setModSignalFunction(signal), [setModSignalFunction]);
    const config = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
      oscillatorKey, detuneCents: productionFine ? ({oscillator1:2,oscillator2:-1,oscillator3:0}[oscillatorKey]) : 0, volumeBoost: 1, oscillatorModulation: manager,
      createOscillator: (p: Parameters<typeof createBaseOscillator>[0], m?: AudioNode) => {
        const voice = createBaseOscillator(p, () => { throw Error("Standard waveform fixture"); }, m);
        const start = voice.start;
        voice.start = hz => {
          start(hz);
          if (!native) Object.defineProperty(voice.getNode()!.frequency, "cancelAndHoldAtTime", { value: undefined });
        };
        return voice;
      },
    });
    const a = useOscillatorFactory(context, output, config("oscillator1"));
    const b = useOscillatorFactory(context, output, config("oscillator2"));
    const c = useOscillatorFactory(context, output, config("oscillator3"));
    return useEnvelopes({ audioContext: context, loudnessEnvelopeGain: gate, osc1: a, osc2: b, osc3: c,
      filterNode: null, filterEnvelope: filter });
  }, { initialProps: ports });
  const patch = (update: Parameters<typeof createMockStore>[0]) => { Object.assign(state, update); hook.rerender(ports); };
  const node = audio.oscillators[2];
  const gainNode = [...audio.edges.get(node)!][0] as GainNode;
  const advance = (ms: number) => act(() => audio.advance(ms));
  const on = (note: string, source: "pointer" | "midi" = "pointer") => act(() => { hook.result.current.noteOn?.(note, source); });
  const off = (note: string, source: "pointer" | "midi" = "pointer") => act(() => { hook.result.current.noteOff?.(note, source); });
  return { ...audio, ...hook, replace(next: typeof ports) { ports = next; hook.rerender(ports); }, state, node, gainNode, vca, mixer, filter, signal, patch, advance, on, off,
    hz: (at = audio.context.currentTime) => audio.effectivePitch(node, at),
    gain: () => audio.param(gainNode.gain).at(audio.context.currentTime),
    gate: () => audio.param(vca.gain).at(audio.context.currentTime),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

it.each([44100, 48000, 96000])("is a mixer-enabled fixed voice at %s Hz, gated by the shared VCA", rate => {
  const h = setup(rate); h.advance(5);
  expect(h.hz()).toBe(440); expect(h.gain()).toBe(calculateVolume(5, 1)); expect(h.gate()).toBe(0);
  const graph = [...h.graphEvents], pitch = [...h.param(h.node.frequency).calls];
  h.on("C4"); h.advance(500); expect(h.hz()).toBe(440); expect(h.gate()).toBeGreaterThan(0);
  h.on("G5", "midi"); h.advance(100); h.off("G5", "midi"); h.advance(100);
  expect(h.hz()).toBe(440); expect(h.param(h.node.frequency).calls).toEqual(pitch);
  h.off("C4"); h.advance(3000); expect(h.gate()).toBe(0);
  h.patch({ osc3Control: true }); h.advance(3);
  expect(h.hz()).toBeCloseTo(261.6255653005986, 10); // Last owned note retained in idle.
  h.patch({ osc3Control: false, oscillator3: { ...h.state.oscillator3, enabled: false } }); h.advance(3);
  expect(h.gain()).toBe(0);
  h.patch({ oscillator3: { ...h.state.oscillator3, enabled: true, volume: createVolumeRange(0) } }); expect(h.gain()).toBe(0);
  h.patch({ oscillator3: { ...h.state.oscillator3, volume: createVolumeRange(7) } }); expect(h.gain()).toBe(calculateVolume(7, 1));
  expect(h.graphEvents).toEqual(graph);
  h.unmount(); expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0); expect(vi.getTimerCount()).toBe(0);
});

it.each([-12, -8, -4, 0, 4, 8, 12])("uses the approved six-octave taper, including saved value %s", frequency => {
  const h = setup();
  h.patch({ oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(frequency) } }); h.advance(3);
  expect(h.hz()).toBeCloseTo(Math.max(20, 440 * 2 ** (frequency * 3 / 8)), 9);
  h.on("C6"); h.advance(10); expect(h.hz()).toBeCloseTo(Math.max(20, 440 * 2 ** (frequency * 3 / 8)), 9);
  h.patch({ osc3Control: true }); h.advance(3);
  expect(h.hz()).toBeCloseTo(1046.5022612023945 * 2 ** (frequency / 12), 8);
});

it.each(["32", "16", "8", "4", "2", "lo"] as const)("preserves %s footage, master tuning, bend and modulation off-keyboard", range => {
  const h = setup(); h.on("C4"); h.advance(50);
  h.patch({ oscillator3: { ...h.state.oscillator3, range, frequency: createFrequencyRange(4) },
    masterTune: createMasterTuneRange(2), pitchWheel: createPitchWheelRange(75),
    oscillatorModulationOn: true, modWheel: createModWheelRange(50) }); h.advance(32);
  const factor = { "32": .25, "16": .5, "8": 1, "4": 2, "2": 4, lo: 1 / 128 }[range];
  expect(h.hz()).toBeCloseTo(440 * factor * 2 ** (1.5 + 2 / 12 + 137.5 / 1200), 8);
  h.patch({ oscillatorModulationOn: false }); h.advance(3);
  expect(h.hz()).toBeCloseTo(440 * factor * 2 ** (1.5 + 2 / 12 + 100 / 1200), 8);
});

it.each([44100, 48000, 96000])("keeps the existing floor and post-footage Nyquist guards at %s", rate => {
  const h = setup(rate);
  h.patch({ masterTune: createMasterTuneRange(-12), oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(-12), range: "32" } }); h.advance(5);
  expect(h.hz()).toBe(5); // Existing unscaled 20 Hz floor, then footage .25.
  h.patch({ masterTune: createMasterTuneRange(12), pitchWheel: createPitchWheelRange(100),
    oscillatorModulationOn: true, modWheel: createModWheelRange(100),
    oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(12), range: "2" } }); h.advance(32);
  const ceiling = Math.min(22050, rate / 2 / (4 * 2 ** (351 / 1200)));
  expect(h.hz()).toBeCloseTo(ceiling * 4 * 2 ** (350 / 1200), 8); expect(h.hz()).toBeLessThan(rate / 2);
});

it.each([true, false].flatMap(native => ["up", "down", "handback", "deadline", "rapid"].map(path => ({ native, path }))))(
  "maintains hidden tracked glide through $path and rejoins continuously (native hold $native)", ({ native, path }) => {
    const h = setup(48000, native); h.on("A4"); h.advance(10);
    h.patch({ glideOn: true, glideTime: createGlideTimeRange(10) });
    h.on("A5", "midi");
    const duration = calculateGlideTime(10) * 1000;
    h.advance(path === "deadline" ? duration - 1 : 400);
    if (path === "down" || path === "handback") {
      h.off("A5", "midi");
      if (path === "down") h.on("A3", "midi");
      h.advance(200);
    }
    const gate = [...h.param(h.vca.gain).calls], filter = h.filter.triggerAttack.mock.calls.length, graph = [...h.graphEvents];
    if (path === "rapid") { h.patch({ osc3Control: true }); h.advance(1); h.patch({ osc3Control: false }); h.advance(1); }
    const now = h.context.currentTime, before = h.hz();
    h.patch({ osc3Control: true }); expect(h.hz()).toBeCloseTo(before, 10);
    const ref = h.oscillators[0];
    const bridge = path === "deadline" ? .001 : .003;
    for (const time of [now + bridge, now + .1, now + 3]) expect(h.hz(time)).toBeCloseTo(h.effectivePitch(ref, time), 9);
    expect(h.param(h.node.frequency).calls.slice(-1)[0].time).toBe(h.param(ref.frequency).calls.slice(-1)[0].time);
    expect(h.param(h.vca.gain).calls).toEqual(gate); expect(h.filter.triggerAttack.mock.calls).toHaveLength(filter); expect(h.graphEvents).toEqual(graph);
  }
);

it("keeps a new handback authoritative even during the mode bridge and live knob edits", () => {
  const h = setup(); h.on("A4"); h.advance(10); h.patch({ glideOn: true, glideTime: createGlideTimeRange(10) });
  h.on("A5", "midi"); h.advance(400); h.patch({ osc3Control: true }); h.advance(1);
  h.off("A5", "midi"); h.advance(1);
  h.patch({ masterTune: createMasterTuneRange(1), oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(1) },
    oscillator1: { ...h.state.oscillator1, frequency: createFrequencyRange(1) } }); h.advance(3);
  const now = h.context.currentTime;
  for (const time of [now, now + .5, now + 3]) expect(h.hz(time)).toBeCloseTo(h.effectivePitch(h.oscillators[0], time), 9);
});

it("preserves a release and does not rewrite gates, resample modulation or allocate on pitch edits", () => {
  const h = setup(); h.on("G4"); h.advance(500); h.off("G4"); h.advance(1);
  const envelope = [...h.param(h.vca.gain).calls], graph = [...h.graphEvents], attacks = h.filter.triggerAttack.mock.calls.length;
  const calls = h.signal.mock.calls.length;
  h.patch({ oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(2), waveform: "triangle" } });
  h.patch({ osc3Control: true }); h.patch({ osc3Control: false });
  expect(h.signal.mock.calls).toHaveLength(calls);
  expect(h.param(h.vca.gain).calls).toEqual(envelope); expect(h.graphEvents).toEqual(graph); expect(h.filter.triggerAttack.mock.calls).toHaveLength(attacks);
  h.advance(3000); expect(h.gate()).toBe(0);
});

it("keeps the synthetic OSC3 source's existing rate and phase independent of audible pitch controls", () => {
  const state = createMockStore({ osc3FilterEgSwitch: false, noiseLfoSwitch: true, modMix: createModMixRange(0),
    oscillator3: { ...createMockStore().oscillator3, waveform: "sawtooth", range: "8" } });
  vi.mocked(useSynthStore).mockImplementation(() => state);
  const h = renderHook(useModulationSources);
  const times = [0, .013, .037, .099, .251];
  const sample = () => times.map(t => h.result.current.getModulationSignal(t));
  const original = sample(); expect(original).toEqual(times.map(t => 2 * ((10 * t) % 1) - 1));
  Object.assign(state, { osc3Control: false, masterTune: 12, pitchWheel: 100,
    oscillator3: { ...state.oscillator3, frequency: 8, enabled: false } }); h.rerender();
  expect(sample()).toEqual(original);
});


it.each([true, false])("bridges to fixed pitch continuously and does not restart that bridge on a note (native hold %s)", native => {
  const h = setup(48000, native); h.patch({ osc3Control: true }); h.on("A5"); h.advance(5);
  const now = h.context.currentTime; expect(h.hz()).toBe(880);
  h.patch({ osc3Control: false }); expect(h.hz()).toBe(880);
  expect(h.hz(now + .0015)).toBeCloseTo(660, 9);
  h.advance(1); const schedule = [...h.param(h.node.frequency).calls]; h.on("A3", "midi");
  expect(h.param(h.node.frequency).calls).toEqual(schedule);
  expect(h.hz(now + .003)).toBe(440);
  h.advance(3); h.patch({ osc3Control: true }); h.advance(3); expect(h.hz()).toBe(220);
});

it("uses current off-mode controls after context replacement and rejects callbacks from the retired graph", () => {
  const h = setup(); h.on("A5"); h.advance(5);
  const stale = h.result.current;
  h.replace({ context: null, output: null, gate: null });
  h.patch({ oscillator3: { ...h.state.oscillator3, frequency: createFrequencyRange(4), range: "16" } });
  const next = recordingAudioContext(); const mixer = next.context.createGain(), vca = next.context.createGain(); vca.gain.value = 0;
  h.replace({ context: next.context, output: mixer, gate: vca }); act(() => next.advance(5));
  const node = next.oscillators[2];
  expect(next.effectivePitch(node)).toBeCloseTo(220 * 2 ** 1.5, 10);
  const schedules = next.oscillators.map(n => [...next.param(n.frequency).calls]);
  act(() => stale.noteOn?.("C6", "midi"));
  next.oscillators.forEach((n, i) => expect(next.param(n.frequency).calls).toEqual(schedules[i]));
  expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0);
  h.unmount(); expect(next.running.size).toBe(0); expect(next.runningControls.size).toBe(0);
});


it.each(["tuning", "range"])("keeps hidden glide equivalent through live %s edits before rejoining", edit => {
  const h = setup(); h.on("A4"); h.advance(10); h.patch({ glideOn: true, glideTime: createGlideTimeRange(10) });
  h.on("A5", "midi"); h.advance(400);
  const update = edit === "tuning" ? { frequency: createFrequencyRange(4) } : { range: "4" as const };
  h.patch({ masterTune: createMasterTuneRange(2), oscillator3: { ...h.state.oscillator3, ...update },
    oscillator1: { ...h.state.oscillator1, ...update } }); h.advance(1);
  h.off("A5", "midi"); h.advance(.5); // New gate during the hidden tuning bridge.
  const before = h.hz(); h.patch({ osc3Control: true }); expect(h.hz()).toBeCloseTo(before, 10);
  const now = h.context.currentTime;
  for (const time of [now + .003, now + .1, now + 3]) expect(h.hz(time)).toBeCloseTo(h.effectivePitch(h.oscillators[0], time), 9);
  expect(h.param(h.node.frequency).calls.slice(-1)[0].time).toBe(h.param(h.oscillators[0].frequency).calls.slice(-1)[0].time);
});


it("retargets fixed-pitch OSC3 when only its footage changes", () => {
  const h = setup(); h.on("C5"); h.advance(500);
  const graph = [...h.graphEvents], gate = [...h.param(h.vca.gain).calls];
  const attacks = h.filter.triggerAttack.mock.calls.length, gain = h.gain();
  const otherSchedules = h.oscillators.slice(0, 2).map(node => [...h.param(node.frequency).calls]);
  expect(h.hz()).toBe(440);
  const now = h.context.currentTime;
  h.patch({ oscillator3: { ...h.state.oscillator3, range: "4" } }); // No tuning/mode edit to mask the range path.
  expect(h.hz(now)).toBe(440);
  expect(h.hz(now + .0015)).toBeCloseTo(660, 9);
  h.advance(3); expect(h.hz()).toBe(880);
  h.patch({ oscillator3: { ...h.state.oscillator3, range: "32" } }); h.advance(3);
  expect(h.hz()).toBe(110);
  h.oscillators.slice(0, 2).forEach((node, i) => expect(h.param(node.frequency).calls).toEqual(otherSchedules[i]));
  expect(h.graphEvents).toEqual(graph); expect(h.param(h.vca.gain).calls).toEqual(gate);
  expect(h.filter.triggerAttack.mock.calls).toHaveLength(attacks); expect(h.gain()).toBe(gain);
  h.patch({ osc3Control: true }); h.advance(3);
  expect(h.hz()).toBeCloseTo(523.2511306011972 / 4, 10);
});


it.each(["oscillator1", "oscillator2", "oscillator3"] as const)("$key LO retains tracking, floor and original glide deadline", key => {
  const h = setup(48000, true, true); h.patch({ osc3Control: true, [key]: { ...h.state[key], range: "lo" } });
  h.on("A4"); h.advance(5); const node = h.oscillators[Number(key.slice(-1)) - 1];
  const ratio = 2 ** (({oscillator1:2,oscillator2:-1,oscillator3:0}[key]) / 1200);
  expect(h.effectivePitch(node)).toBeCloseTo(440 / 128 * ratio, 10);
  h.patch({ glideOn: true, glideTime: createGlideTimeRange(10) }); h.on("A5", "midi");
  const now = h.context.currentTime;
  expect(h.effectivePitch(node, now + 1)).toBeCloseTo(660 / 128 * ratio, 10);
  expect(h.effectivePitch(node, now + 2)).toBeCloseTo(880 / 128 * ratio, 10);
});

it.each(["triangle", "sawtooth", "pulse1", "pulse2", "pulse3"] as const)("preserves synthetic LO %s samples at 5 Hz", waveform => {
  const state = createMockStore({ osc3FilterEgSwitch: false, noiseLfoSwitch: true, modMix: createModMixRange(0),
    oscillator3: { ...createMockStore().oscillator3, waveform, range: "lo" } });
  vi.mocked(useSynthStore).mockImplementation(() => state);
  const h = renderHook(useModulationSources);
  for (const t of [0, .013, .037, .099, .251]) {
    const phase = (5 * t) % 1;
    const expected = waveform === "sawtooth" ? 2 * phase - 1 : waveform === "triangle" ? (phase < .5 ? 4 * phase - 1 : 3 - 4 * phase) : phase < ({pulse1:.5,pulse2:.8,pulse3:.2}[waveform]) ? 1 : -1;
    expect(h.result.current.getModulationSignal(t)).toBe(expected);
    state.osc3Control = false; h.rerender();
    expect(h.result.current.getModulationSignal(t)).toBe(expected);
  }
});


it.each([ ["32",2.5], ["16",5], ["8",10], ["4",20], ["2",40], ["lo",5] ] as const)("pins synthetic OSC3 %s at exactly %s Hz", (range,hz) => {
  const state=createMockStore({osc3FilterEgSwitch:false,noiseLfoSwitch:true,modMix:createModMixRange(0),
    oscillator3:{...createMockStore().oscillator3,waveform:"sawtooth",range}});
  vi.mocked(useSynthStore).mockImplementation(()=>state);
  const h=renderHook(useModulationSources);
  for(const t of [.013,.037,.099,.251]) expect(h.result.current.getModulationSignal(t)).toBe(2*((hz*t)%1)-1);
});
