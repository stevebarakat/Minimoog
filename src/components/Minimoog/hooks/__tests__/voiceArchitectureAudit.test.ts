import { createElement, useEffect, useRef } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createFilterCutoffRange, createFilterContourRange, createFrequencyRange, createGlideTimeRange, createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useMidiMessageHandler } from "@/components/Keyboard/hooks/useMidiMessageHandler";
import type { Note } from "@/types/note";
import { loadStateFromURL } from "@/utils/urlUtils";
import { calculateKeyboardControlledCutoff, mapEnvelopeTime } from "@/utils/core";
import { useFilterEnvelope } from "../useFilterEnvelope";
import { useModulationManager } from "../useModulationManager";
import { useEnvelopes } from "../useEnvelopes";
import { ToastContext } from "@/components/Toast/hooks/useToast";
import { useAudioContextManagement } from "../useAudioContextManagement";
import { notifyInstrumentPowerOff } from "@/utils/audioPowerLifecycle";
import { useCoreAudioNodes } from "../useCoreAudioNodes";
import { useLoudnessEnvelope } from "../useLoudnessEnvelope";

import { defect } from "@/test/expectedDefect";

vi.unmock("@/store/synthStore");
vi.mock("@/utils", async (original) => ({
  ...await original<typeof import("@/utils")>(),
  ...await import("@/utils/typedStorage"),
  ...await import("@/utils/nodePoolingUtils"),
}));

// All original architecture findings are ordinary passing contracts.
const regression = it;

class AuditWorklet {
  port = { postMessage: vi.fn() };
}

beforeEach(() => {
  vi.mocked(window.matchMedia).mockImplementation(query => ({matches:false,media:query,onchange:null,addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:vi.fn()}));
  vi.useFakeTimers();
  vi.stubGlobal("AudioWorkletNode", AuditWorklet);
  const state = createMockStore({ glideOn: false, osc3Control: true, filterModulationOn: false,
    keyboardControl1: true, keyboardControl2: true, decaySwitchOn: true, filterCutoff: createFilterCutoffRange(-2),
    glideTime: createGlideTimeRange(10),
    setAudioContext: (audioContext) => useSynthStore.setState({ audioContext }),
    setActiveKeys: (note) => useSynthStore.setState((current) => ({ activeKeys: typeof note === "function" ? note(current.activeKeys) : note })),
  });
  state.oscillator3 = { ...state.oscillator3, frequency: createFrequencyRange(0) };
  useSynthStore.setState(state);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState({}, "", "/");
});

function setup(options: { ready?: boolean; renderInitialZero?: boolean; filter?: boolean; signal?: (time: number) => number } = {}) {
  const audio = recordingAudioContext();
  // The shared mock's lifecycle promises do not change state or emit events.
  // Model those explicitly here; its audio clock is only advanced via advance.
  let contextState: AudioContextState = "running";
  const events = new EventTarget();
  Object.defineProperty(audio.context, "state", { get: () => contextState });
  audio.context.addEventListener = events.addEventListener.bind(events);
  audio.context.removeEventListener = events.removeEventListener.bind(events);
  vi.spyOn(audio.context, "suspend").mockImplementation(async () => {
    contextState = "suspended"; events.dispatchEvent(new Event("statechange"));
  });
  vi.spyOn(audio.context, "resume").mockImplementation(async () => {
    contextState = "running"; events.dispatchEvent(new Event("statechange"));
  });
  const { result: core } = renderHook(() => useCoreAudioNodes(audio.context));
  const mixer = core.current.mixerNode!;
  const vca = core.current.loudnessEnvelopeGain!;
  expect(mixer).not.toBeNull(); expect(vca).not.toBeNull();
  mixer.connect(vca); vca.connect(audio.context.destination);
  // Other diagnoses start from a rendered zero to isolate them from #1.
  // The startup diagnosis deliberately leaves the first quantum unprocessed.
  if (options.renderInitialZero !== false) {
    audio.advance(Math.ceil(audio.quantumFrames / audio.context.sampleRate * 1000));
  }
  const filter = options.filter ? new AudioWorkletNode(audio.context, "audit") : null;
  const initialProps = { context: options.ready === false ? null : audio.context as AudioContext | null };
  const { result, rerender, unmount } = renderHook(({ context }) => {
    const modulation = useModulationManager(context);
    const setSignal = modulation.setModSignalFunction;
    useEffect(() => setSignal(options.signal ?? (() => 1)), [setSignal]);
    const config = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
      oscillatorKey, detuneCents: 0, volumeBoost: 1, oscillatorModulation: modulation,
      createOscillator: (params: Parameters<typeof createBaseOscillator>[0], target?: AudioNode) =>
        createBaseOscillator(params, () => { throw new Error("Fixture uses standard waves"); }, target),
    });
    const target = context ? mixer : null;
    const a = useOscillatorFactory(context, target, config("oscillator1"));
    const b = useOscillatorFactory(context, target, config("oscillator2"));
    const c = useOscillatorFactory(context, target, config("oscillator3"));
    const envelope = useFilterEnvelope({ audioContext: context, filterNode: filter });
    const synth = useEnvelopes({ audioContext: context, loudnessEnvelopeGain: context ? vca : null,
      osc1: a, osc2: b, osc3: c, filterNode: filter, filterEnvelope: envelope });
    const synthRef = useRef(synth);
    useEffect(() => { synthRef.current = synth; });
    const pressed = useRef(new Map<string, string>());
    const active = useRef<Note | null>(null);
    const midi = useMidiMessageHandler({ synthObjRef: synthRef, pressedKeysRef: pressed,
      activeKeysRef: active, setActiveKeysRef: { current: useSynthStore.getState().setActiveKeys },
      pendingMod: { current: null }, pendingPitch: { current: null } });
    return { synth, midi, pressed };
  }, { initialProps });
  return { ...audio, mixer, vca, result, filter, unmount,
    gain: audio.param(vca.gain),
    tick: audio.advance,
    pitch: (node: OscillatorNode, time = audio.context.currentTime) =>
      audio.effectivePitch(node, time),
    advance: (ms: number) => act(() => audio.advance(ms)),
    patch: (state: NonNullable<Parameters<typeof createMockStore>[0]>) => act(() => useSynthStore.setState(state)),
    attack: (note = "A4") => act(() => result.current.synth.triggerAttack(note)),
    release: () => act(() => result.current.synth.triggerRelease()),
    ready: () => rerender({ context: audio.context }),
    midi: (status: number, note: number) => act(() => result.current.midi({ data: new Uint8Array([status, note, 100]) })),
  };
}

it("#1 first attack starts at the scheduled VCA zero even when the getter is stale", () => {
  const audio = recordingAudioContext();
  const { result } = renderHook(() => {
    const core = useCoreAudioNodes(audio.context);
    const loudness = useLoudnessEnvelope({ audioContext: audio.context, loudnessEnvelopeGain: core.loudnessEnvelopeGain });
    return { core, loudness };
  });
  const vca = result.current.core.loudnessEnvelopeGain;
  expect(vca).not.toBeNull();
  expect(audio.param(vca!.gain).at(audio.context.currentTime)).toBe(0);
  act(() => audio.advance(50));
  const now = audio.context.currentTime;
  act(() => result.current.loudness.triggerAttack());
  const gain = audio.param(vca!.gain);
  expect(gain.at(now), "first attack cannot overwrite idle zero with the stale default").toBe(0);
  const attack = mapEnvelopeTime(useSynthStore.getState().loudnessAttack);
  expect(gain.at(now + attack / 2)).toBeCloseTo(0.5, 14);
  expect(gain.at(now + attack)).toBe(1);
});

for (const { direction, initial, next } of [
  { direction: "positive", initial: 50, next: 75 },
  { direction: "negative", initial: 50, next: 25 },
  { direction: "centering", initial: 75, next: 50 },
]) regression(`#2 ${direction} bend during glide preserves its remaining timeline`, () => {
  const h = setup(); h.patch({ glideOn: true, pitchWheel: createPitchWheelRange(initial) });
  h.attack("A4"); h.advance(5);
  h.attack("A5"); h.advance(500); // One quarter of the selected 2s glide.
  const node = h.oscillators[0];
  const deadline = h.context.currentTime + 1.5;
  const before = h.pitch(node);
  h.patch({ pitchWheel: createPitchWheelRange(next) });
  h.advance(3); // The implementation's rapid retune, not arbitrary test slack.
  const after = h.pitch(node);
  expect(before).toBeCloseTo(550 * 2 ** ((initial - 50) * 4 / 1200), 10);
  const expected = (440 + 440 * 0.503 / 2) * 2 ** ((next - 50) * 4 / 1200);
  const midpoint = h.pitch(node, deadline - 0.75);
  const endpoint = h.pitch(node, deadline);
  defect(() => {
    expect(after, "bend must retain the original 2s glide trajectory").toBeCloseTo(expected, 10);
    expect(midpoint).toBeCloseTo((440 + 440 * 1.25 / 2) * 2 ** ((next - 50) * 4 / 1200), 10);
    expect(endpoint).toBeCloseTo(880 * 2 ** ((next - 50) * 4 / 1200), 10);
  });
});

regression("#3 moving modulation depth must not repeatedly suppress a nonzero modulation signal", () => {
  const h = setup(); h.patch({ oscillatorModulationOn: true, modWheel: createModWheelRange(100),
    oscillator2: { ...useSynthStore.getState().oscillator2, frequency: createFrequencyRange(0) } });
  h.attack(); h.advance(32); // Two complete modulation ticks establish nonzero detune.
  const depths = () => h.oscillators.map(node => h.computed(node.detune));
  expect(depths()).toEqual([150, 150, 150]);
  const levels: number[] = [];
  for (const depth of [90, 80, 70, 60]) {
    h.patch({ modWheel: createModWheelRange(depth) });
    for (let millisecond = 0; millisecond < 8; millisecond++) {
      h.advance(1);
      levels.push(...depths());
    }
  }
  h.advance(32);
  expect(depths()).toEqual([54, 54, 54]); // Depth 60 eventually applies once edits stop.
  defect(() => {
    expect(levels.every((value) => value > 0), `nonzero signal/depth was suppressed: ${levels}`).toBe(true);
    expect(h.oscillators, "three persistent voice oscillators").toHaveLength(3);
    expect(h.controlSources, "three separate persistent modulation control sources").toHaveLength(3);
    const graph = [...h.graphEvents], gains = h.gains.length;
    for (let i = 0; i < 100; i++) { h.attack(i % 2 ? "A4" : "B4"); h.release(); }
    h.patch({ oscillatorModulationOn: false });
    h.patch({ oscillatorModulationOn: true, modWheel: createModWheelRange(0) });
    h.patch({ modWheel: createModWheelRange(100) });
    expect(h.graphEvents).toEqual(graph);
    expect(h.gains).toHaveLength(gains);
    expect(h.running.size).toBe(3); expect(h.runningControls.size).toBe(3);
    h.unmount();
    expect(h.running.size).toBe(0); expect(h.runningControls.size).toBe(0);
    for (const source of h.controlSources) expect(h.connections.get(source)?.size).toBe(0);
    for (const targets of h.connections.values()) for (const voice of h.oscillators) expect(targets.has(voice.detune)).toBe(false);
  });
});

// Approved fixed-pitch mode: rejoin the tracked pitch through a continuous 3 ms bridge.
for (const olderNote of [false, true]) regression(`#4 older pitch ${olderNote}: enabling OSC3 keyboard control mid-note must not expose its startup pitch`, () => {
  const h = setup();
  if (olderNote) { h.attack("C4"); h.advance(5); }
  h.patch({ osc3Control: false });
  act(() => h.result.current.synth.noteOn?.("A5", "pointer")); h.advance(5);
  expect(useSynthStore.getState().activeKeys).toBe("A5");
  const node = h.oscillators[2], [gain] = h.edges.get(node)!;
  h.patch({ osc3Control: true });
  expect(h.param((gain as GainNode).gain).at(h.context.currentTime)).toBeGreaterThan(0);
  h.advance(3);
  expect(h.pitch(node), "OSC3 must rejoin the held A5").toBe(880);
});

it.each([false, true].flatMap(glide => ["sustain", "overlap", "handback"].map(path => [glide, path] as const)))(
  "OSC3 rejoin follows %s glide and %s priority without retriggering", (glide, path) => {
    const signal = vi.fn(() => 1), h = setup({ signal, filter: true });
    h.patch({ osc3Control: false, glideOn: glide, masterTune: createMasterTuneRange(2),
      pitchWheel: createPitchWheelRange(75), oscillatorModulationOn: true, modWheel: createModWheelRange(50),
      oscillator3: { ...useSynthStore.getState().oscillator3, frequency: createFrequencyRange(-1), range: "4" } });
    act(() => h.result.current.synth.noteOn?.("A4", "pointer")); h.advance(32);
    if (path !== "sustain") {
      act(() => h.result.current.synth.noteOn?.("A5", "midi")); h.advance(500);
      if (path === "handback") {
        act(() => h.result.current.synth.noteOff?.("A5", "midi")); h.advance(500);
      }
    }
    const node = h.oscillators[2], [gain] = h.edges.get(node)!;
    expect(h.param((gain as GainNode).gain).at(h.context.currentTime)).toBeGreaterThan(0);
    expect(h.computed(node.detune)).toBe(137.5); // Establish bend + nonzero modulation.
    const schedules = h.oscillators.map(osc => [...h.param(osc.frequency).calls]);
    const gate = [...h.gain.calls], graph = [...h.graphEvents], calls = signal.mock.calls.length;
    const filterCalls = [...vi.mocked(h.filter!.port.postMessage).mock.calls];
    const now = h.context.currentTime, before = h.pitch(node);
    h.patch({ osc3Control: true });
    expect(h.pitch(node, now)).toBeCloseTo(before, 10);
    expect(h.param((gain as GainNode).gain).at(now)).toBeGreaterThan(0);
    for (const time of [now + .003, now + 2]) {
      expect(h.pitch(node, time) / h.pitch(h.oscillators[0], time), "OSC3 effective pitch follows held trajectory and own tuning/footage")
        .toBeCloseTo(2 * 2 ** (-1 / 12), 10);
    }
    h.oscillators.slice(0, 2).forEach((osc, index) => expect(h.param(osc.frequency).calls).toEqual(schedules[index]));
    expect(h.gain.calls).toEqual(gate); expect(h.graphEvents).toEqual(graph);
    expect(signal.mock.calls).toHaveLength(calls);
    expect(vi.mocked(h.filter!.port.postMessage).mock.calls).toEqual(filterCalls);
    expect(h.running.size).toBe(3); expect(h.runningControls.size).toBe(3);
    act(() => h.result.current.synth.noteOff?.("A4", "pointer"));
    if (path === "overlap") act(() => h.result.current.synth.noteOff?.("A5", "midi"));
    h.advance(3000); expect(h.gain.at(h.context.currentTime)).toBe(0);
    h.patch({ osc3Control: false });
    expect(h.param((gain as GainNode).gain).at(h.context.currentTime)).toBeGreaterThan(0);
  });

function filterAttackCutoffs(h: ReturnType<typeof setup>): number[] {
  return vi.mocked(h.filter!.port.postMessage).mock.calls
    .flatMap(([data]) => data.envelopeAttack ? [data.envelopeAttack.startCutoff] : []);
}

// Full tracking above C4, enhanced by the existing quarter-per-octave term.
function trackedCutoff(octavesAboveC4: number) {
  return calculateKeyboardControlledCutoff(useSynthStore.getState().filterCutoff, octavesAboveC4 * (1 + octavesAboveC4 * 0.25));
}

regression("#5 overlapping MIDI attack must use the new note's filter keyboard tracking", () => {
  const h = setup({ filter: true });
  h.midi(0x90, 67); // G4 has nonzero tracking; no-note tracking cannot pass.
  h.midi(0x90, 72);
  expect(useSynthStore.getState().activeKeys).toBe("C5");
  const overlap = filterAttackCutoffs(h);
  expect(overlap.length).toBeGreaterThanOrEqual(2);
  h.midi(0x80, 72);
  expect(useSynthStore.getState().activeKeys).toBe("G4");
  const handback = filterAttackCutoffs(h);
  defect(() => {
    expect(overlap[overlap.length - 1], "C5 attack used the previous G4 cutoff").toBe(trackedCutoff(1));
    expect(handback[handback.length - 1], "G4 handback used the released C5 cutoff").toBe(trackedCutoff(7 / 12));
  });
});

// Not a PR #15 regression: the first attack already ran before its note was
// published to the filter hook. Tracked apart from the overlap finding.
regression("preexisting: first MIDI note must use its own filter keyboard tracking", () => {
  const h = setup({ filter: true });
  h.midi(0x90, 67);
  expect(useSynthStore.getState().activeKeys).toBe("G4");
  const [first] = filterAttackCutoffs(h);
  expect(first).toBeGreaterThan(0);
  defect(() => expect(first, "first G4 attack used no-note tracking").toBe(trackedCutoff(7 / 12)));
});

regression("#6 invalid URL volume is contained instead of escaping the voice update effect", () => {
  const h = setup();
  window.history.replaceState({}, "", "/?osc1_waveform=sawtooth&osc1_freq=0&osc1_range=8&osc1_enabled=true&osc1_volume=bad");
  const invalid = loadStateFromURL();

  vi.spyOn(console, "error").mockImplementation(() => {});
  let escaped: unknown;
  try { if (invalid) h.patch(invalid); } catch (error) { escaped = error; }
  if (escaped !== undefined && (!(escaped instanceof TypeError) || !escaped.message.includes("finite float"))) throw escaped;
  defect(() => expect(escaped, "native non-finite parameter error escaped a React effect").toBeUndefined());
  expect(h.running.size).toBe(3);
  for (const node of h.oscillators) {
    expect(h.running.has(node)).toBe(true);
    expect(h.edges.get(node)?.size).toBe(1);
    for (const target of h.edges.get(node) ?? []) {
      expect(Number.isFinite(h.param((target as GainNode).gain).at(h.context.currentTime))).toBe(true);
    }
  }
});

// A power change may legitimately fade before suspending. Run the clocks while
// it is pending; audio time only moves until the context suspends.
async function switchPower(h: ReturnType<typeof setup>, change: () => Promise<void>) {
  await act(async () => {
    const progress = { settled: false };
    const transition = change().finally(() => { progress.settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    for (let ms = 0; !progress.settled; ms++) {
      if (ms === 1000) throw new Error("Power transition did not settle within one second");
      h.tick(1);
      await vi.advanceTimersByTimeAsync(0);
    }
    await transition;
  });
}

async function powerControls(h: ReturnType<typeof setup>) {
  vi.mocked(globalThis.AudioContext).mockImplementationOnce(() => h.context);
  const control = renderHook(useAudioContextManagement, { wrapper: ({ children }) => createElement(ToastContext.Provider, { value: { showToast: vi.fn(), closeToast: vi.fn(), removeToast: vi.fn(), setPresentationPaused: vi.fn() } }, children) });
  await switchPower(h, () => control.result.current.onInitialize());
  expect(control.result.current.audioContext).toBe(h.context);
  return control;
}

// Explicit instrument power-off discards released tails, while browser
// suspension and still-held notes have separate preservation contracts.
it("#7 explicit power-off discards an unheld release tail", async () => {
  const h = setup();
  act(() => h.result.current.synth.noteOn?.("A4", "pointer")); h.advance(500);
  act(() => h.result.current.synth.noteOff?.("A4", "pointer")); h.advance(20);
  expect(useSynthStore.getState().activeKeys).toBeNull();
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  const control = await powerControls(h);
  await switchPower(h, () => control.result.current.onDispose());
  expect(h.context.state).toBe("suspended");
  const pausedTime = h.context.currentTime;
  // Wall time passes while audio time is frozen. No second release is issued:
  // every physical key is already up, unlike the previous browser check.
  act(() => vi.advanceTimersByTime(1000));
  expect(h.context.currentTime).toBe(pausedTime);
  await switchPower(h, () => control.result.current.onInitialize());
  expect(h.gain.at(h.context.currentTime), "released tail must remain zero at resume").toBe(0);
});

regression("#8 MIDI ownership held before context readiness survives a later note's handback", () => {
  const h = setup({ ready: false });
  h.midi(0x90, 60);
  expect([...h.result.current.pressed.current.values()]).toEqual(["C4"]);
  h.ready();
  // Approved policy: readiness itself sounds the note, without another event.
  expect(h.param(h.oscillators[0].frequency).at(h.context.currentTime + .005), "held C4 must sound at readiness").toBeCloseTo(261.6255653005986, 10);
  expect(h.gain.at(h.context.currentTime + .1)).toBeGreaterThan(0);
  h.midi(0x90, 72); h.midi(0x80, 72);
  expect([...h.result.current.pressed.current.values()]).toEqual(["C4"]);
  h.advance(5);
  const currentPitch = h.param(h.oscillators[0].frequency).at(h.context.currentTime);
  defect(() => {
    expect(useSynthStore.getState().activeKeys, "voice ledger forgot still-held C4").toBe("C4");
    expect(currentPitch).toBeCloseTo(261.6255653005986, 10);
    const state = useSynthStore.getState();
    const settled = h.context.currentTime + mapEnvelopeTime(state.loudnessAttack) + mapEnvelopeTime(state.loudnessDecay);
    expect(h.gain.at(settled)).toBeGreaterThan(0);
    const node = h.oscillators[0];
    expect(h.running.has(node)).toBe(true);
    const voiceGain = [...h.edges.get(node)!][0] as GainNode;
    expect(h.param(voiceGain.gain).at(settled)).toBeGreaterThan(0);
    expect(h.edges.get(voiceGain)?.has(h.mixer)).toBe(true);
    expect(h.edges.get(h.mixer)?.has(h.vca)).toBe(true);
    expect(h.edges.get(h.vca)?.has(h.context.destination)).toBe(true);
  });
  h.midi(0x80, 60);
  h.advance(1000);
  expect(h.gain.at(h.context.currentTime)).toBe(0);
});

for (const control of ["master", "oscillator"] as const) regression(`#9 ${control} tuning must not jump on a wheel event`, () => {
  const h = setup(); h.attack(); h.advance(5);
  h.patch(control === "master" ? { masterTune: createMasterTuneRange(1) } : { oscillator1: { ...useSynthStore.getState().oscillator1, frequency: createFrequencyRange(1) } });
  h.advance(10); // Preserve the original settle interval; live tuning is now required.
  const node = h.oscillators[0];
  const before = h.pitch(node);
  h.patch({ pitchWheel: createPitchWheelRange(51) }); h.advance(3);
  const after = h.pitch(node);
  // Approved live-tuning policy: removing the wheel's frequency write alone
  // cannot pass while leaving the knob deferred. Keep the original jump check.
  defect(() => {
    expect(before, "tuning edit must apply live before any wheel gesture").toBeCloseTo(440 * 2 ** (1 / 12), 12);
    expect(after / before, "wheel move included an unexpected master-tune jump").toBeCloseTo(2 ** (4 / 1200), 12);
  });
});

type LiveControl = {
  name: string;
  before: NonNullable<Parameters<typeof createMockStore>[0]>;
  after: NonNullable<Parameters<typeof createMockStore>[0]>;
  expectedHz: number;
};
const liveControls: LiveControl[] = [
  { name: "positive bend", before: {}, after: { pitchWheel: createPitchWheelRange(75) }, expectedHz: 440 * 2 ** (100 / 1200) },
  { name: "negative bend", before: {}, after: { pitchWheel: createPitchWheelRange(25) }, expectedHz: 440 * 2 ** (-100 / 1200) },
  { name: "bend centering", before: { pitchWheel: createPitchWheelRange(75) }, after: { pitchWheel: createPitchWheelRange(50) }, expectedHz: 440 },
  { name: "modulation disable", before: { oscillatorModulationOn: true, modWheel: createModWheelRange(100) }, after: { oscillatorModulationOn: false }, expectedHz: 440 },
  { name: "modulation wheel zero", before: { oscillatorModulationOn: true, modWheel: createModWheelRange(100) }, after: { modWheel: createModWheelRange(0) }, expectedHz: 440 },
];

describe.each(["attack", "sustain", "release"] as const)("live controls during %s", (phase) => {
  it.each(liveControls)("$name changes effective pitch without restarting the gate or graph", ({ before, after, expectedHz }) => {
    const h = setup(); h.patch(before);
    act(() => h.result.current.synth.noteOn?.("A4", "pointer"));
    h.advance(32); // Two modulation ticks, still within the selected attack.
    if (phase !== "attack") {
      const state = useSynthStore.getState();
      h.advance(Math.ceil((mapEnvelopeTime(state.loudnessAttack) + mapEnvelopeTime(state.loudnessDecay)) * 1000));
    }
    if (phase === "release") {
      act(() => h.result.current.synth.noteOff?.("A4", "pointer")); h.advance(20);
    }
    const now = h.context.currentTime;
    const envelope = [...h.gain.calls], graph = [...h.graphEvents], nodes = [...h.oscillators];
    const level = h.gain.at(now), owner = useSynthStore.getState().activeKeys;
    expect(level).toBeGreaterThan(0);
    const priorNode = h.oscillators[0];
    if (before.oscillatorModulationOn) expect(h.computed(priorNode.detune, now)).toBe(150);
    if (before.pitchWheel === 75) expect(h.pitch(priorNode, now)).toBeCloseTo(440 * 2 ** (100 / 1200), 12);
    const oldPitch = h.pitch(priorNode, now);
    h.patch(after);
    if (after.pitchWheel !== undefined) {
      // Any AudioParam and any curve may carry the bend, but it must start at
      // the old pitch, move steadily one way, and arrive at 3 ms, not sooner.
      const progress = Array.from({ length: 13 }, (_, step) =>
        (h.pitch(priorNode, now + step / 4000) - oldPitch) / (expectedHz - oldPitch));
      expect(progress[0]).toBeCloseTo(0, 9);
      progress.slice(1).forEach((value, index) => expect(value - progress[index]).toBeGreaterThanOrEqual(-1e-9));
      for (const step of [4, 8]) {
        expect(progress[step], "bend must be under way, not stepped").toBeGreaterThan(0.001);
        expect(progress[step], "bend must not finish early").toBeLessThan(0.999);
      }
      expect(progress[12]).toBeCloseTo(1, 9);
    }
    expect(h.gain.at(now)).toBe(level);
    h.advance(3); // Exact existing bend transition; no extra endpoint slack.
    const node = h.oscillators[0];
    expect(h.pitch(node)).toBeCloseTo(expectedHz, 12);
    expect(h.gain.calls).toEqual(envelope);
    expect(h.graphEvents).toEqual(graph);
    expect(h.oscillators).toEqual(nodes);
    expect(useSynthStore.getState().activeKeys).toBe(owner);
    if (phase === "release") {
      const deadline = envelope[envelope.length - 1].time;
      h.advance(Math.ceil((deadline - h.context.currentTime) * 1000));
      expect(h.gain.at(deadline)).toBe(0);
      expect(useSynthStore.getState().activeKeys).toBeNull();
    } else {
      act(() => h.result.current.synth.noteOff?.("A4", "pointer"));
      expect(useSynthStore.getState().activeKeys).toBeNull();
    }
  });
});

it("a held gate survives the application's power cycle", async () => {
  const h = setup();
  const control = await powerControls(h);
  act(() => h.result.current.synth.noteOn?.("A4", "midi")); h.advance(500);
  const graph = [...h.graphEvents];
  await switchPower(h, () => control.result.current.onDispose());
  expect(h.context.state).toBe("suspended");
  h.advance(1000);
  await switchPower(h, () => control.result.current.onInitialize());
  expect(control.result.current.audioContext).toBe(h.context);
  expect(h.graphEvents).toEqual(graph);
  h.advance(10);
  expect(useSynthStore.getState().activeKeys).toBe("A4");
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  expect(h.pitch(h.oscillators[0])).toBe(440);
  act(() => h.result.current.synth.noteOff?.("A4", "midi"));
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  h.advance(1000);
  expect(h.gain.at(h.context.currentTime)).toBe(0);
});

it("browser suspension freezes a release without discarding it", async () => {
  const h = setup();
  act(() => h.result.current.synth.noteOn?.("A4", "midi")); h.advance(500);
  act(() => h.result.current.synth.noteOff?.("A4", "midi")); h.advance(20);
  const before = h.gain.at(h.context.currentTime), calls = [...h.gain.calls];
  await act(async () => { await h.context.suspend(); });
  h.advance(1000);
  expect(h.gain.at(h.context.currentTime)).toBe(before);
  expect(h.gain.calls).toEqual(calls);
  await act(async () => { await h.context.resume(); });
  expect(h.gain.at(h.context.currentTime)).toBe(before);
  h.advance(1000); expect(h.gain.at(h.context.currentTime)).toBe(0);
});

it("explicit power-off discards a released tail even if the browser already suspended", async () => {
  const h = setup(), control = await powerControls(h);
  act(() => h.result.current.synth.noteOn?.("A4", "midi")); h.advance(500);
  act(() => h.result.current.synth.noteOff?.("A4", "midi")); h.advance(20);
  await act(async () => { await h.context.suspend(); });
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  await switchPower(h, () => control.result.current.onDispose());
  expect(h.context.state).toBe("suspended");
  await switchPower(h, () => control.result.current.onInitialize());
  expect(h.gain.at(h.context.currentTime)).toBe(0);
});

it("power cycling preserves source priority and handback without graph changes", async () => {
  const h = setup(), control = await powerControls(h);
  h.midi(0x90, 69);
  act(() => h.result.current.synth.noteOn?.("C5", "pointer")); h.advance(500);
  const graph = [...h.graphEvents];
  await switchPower(h, () => control.result.current.onDispose());
  await switchPower(h, () => control.result.current.onInitialize());
  act(() => h.result.current.synth.noteOff?.("C5", "pointer")); h.advance(3);
  expect(useSynthStore.getState().activeKeys).toBe("A4");
  expect(h.pitch(h.oscillators[0])).toBe(440);
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  h.midi(0x80, 69); h.advance(20);
  await switchPower(h, () => control.result.current.onDispose());
  await switchPower(h, () => control.result.current.onInitialize());
  expect(h.gain.at(h.context.currentTime)).toBe(0);
  expect(h.graphEvents).toEqual(graph);
});

it("a held note released while powered off stays silent on power-on", async () => {
  const h = setup(), control = await powerControls(h);
  h.midi(0x90, 69); h.advance(500);
  await switchPower(h, () => control.result.current.onDispose());
  h.midi(0x80, 69);
  await switchPower(h, () => control.result.current.onInitialize());
  expect(useSynthStore.getState().activeKeys).toBeNull();
  expect(h.gain.at(h.context.currentTime)).toBe(0);
});

it("teardown unregisters the retired envelope from instrument power notifications", () => {
  const audio = recordingAudioContext(), gain = audio.context.createGain();
  gain.gain.value = 0;
  const { unmount } = renderHook(() => useLoudnessEnvelope({ audioContext: audio.context, loudnessEnvelopeGain: gain }));
  unmount();
  const calls = [...audio.param(gain.gain).calls];
  notifyInstrumentPowerOff(audio.context);
  expect(audio.param(gain.gain).calls).toEqual(calls);
});

it("a final note-off during a pending explicit suspension cannot leave a tail", async () => {
  const h = setup(), control = await powerControls(h);
  h.midi(0x90, 69); h.advance(500);
  const suspend = h.context.suspend.bind(h.context);
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(h.context.suspend).mockImplementationOnce(async () => { await pending; await suspend(); });
  await act(async () => {
    const off = control.result.current.onDispose();
    expect(h.context.state).toBe("running");
    h.midi(0x80, 69);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    finish(); await off;
  });
  await switchPower(h, () => control.result.current.onInitialize());
  expect(h.gain.at(h.context.currentTime)).toBe(0);
  expect(useSynthStore.getState().activeKeys).toBeNull();
});

const refuseSuspension = async () => { throw new DOMException("Suspension refused", "InvalidStateError"); };

function expectPower(h: ReturnType<typeof setup>, control: Awaited<ReturnType<typeof powerControls>>, on: boolean) {
  expect({ state: h.context.state, shownOn: control.result.current.isInitialized, ready: useSynthStore.getState().audioContext.isReady })
    .toEqual({ state: on ? "running" : "suspended", shownOn: on, ready: on });
}

function expectOrdinaryRelease(h: ReturnType<typeof setup>) {
  h.midi(0x90, 72); h.advance(500); h.midi(0x80, 72);
  const released = h.gain.at(h.context.currentTime);
  h.advance(5);
  expect(released).toBeGreaterThan(0);
  expect(h.gain.at(h.context.currentTime), "release must ramp, not cut").toBeGreaterThan(released * 0.5);
  expect(h.gain.at(h.context.currentTime)).toBeLessThan(released);
  h.advance(1000); expect(h.gain.at(h.context.currentTime)).toBe(0);
}

it("a refused power-off leaves the instrument consistently on, with held notes and releases intact", async () => {
  const h = setup(), control = await powerControls(h), graph = [...h.graphEvents];
  h.midi(0x90, 69); h.advance(500);
  vi.mocked(h.context.suspend).mockImplementationOnce(refuseSuspension);
  await switchPower(h, () => control.result.current.onDispose());
  expectPower(h, control, true);
  expect(useSynthStore.getState().activeKeys).toBe("A4");
  h.midi(0x80, 69); h.advance(5);
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  h.advance(1000);
  expectOrdinaryRelease(h);
  await switchPower(h, () => control.result.current.onDispose());
  expectPower(h, control, false);
  expect(h.graphEvents).toEqual(graph);
});

it("power-off during browser suspension stays off when the browser resumes", async () => {
  const h = setup(), control = await powerControls(h), graph = [...h.graphEvents];
  h.midi(0x90, 69); h.advance(500);
  const { onDispose } = control.result.current;
  await act(async () => { await h.context.suspend(); });
  await switchPower(h, onDispose);
  expectPower(h, control, false);
  await act(async () => { await h.context.resume(); });
  expectPower(h, control, false);
  await switchPower(h, () => control.result.current.onInitialize());
  expectPower(h, control, true);
  expect(useSynthStore.getState().activeKeys).toBe("A4");
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  h.midi(0x80, 69); h.advance(1000);
  expectOrdinaryRelease(h);
  expect(h.graphEvents).toEqual(graph);
});

it("a browser resume that cannot be suspended again returns to a consistent on state", async () => {
  const h = setup(), control = await powerControls(h), { onDispose } = control.result.current;
  await act(async () => { await h.context.suspend(); });
  vi.mocked(h.context.suspend).mockImplementation(refuseSuspension);
  await switchPower(h, onDispose);
  await act(async () => { await h.context.resume(); });
  expectPower(h, control, true);
  expectOrdinaryRelease(h);
});

it("a refused power-on stays off and can be retried", async () => {
  const h = setup(), control = await powerControls(h);
  await switchPower(h, () => control.result.current.onDispose());
  vi.mocked(h.context.resume).mockImplementationOnce(async () => { throw new DOMException("Resume refused", "NotAllowedError"); });
  await switchPower(h, () => control.result.current.onInitialize());
  expectPower(h, control, false);
  await switchPower(h, () => control.result.current.onInitialize());
  expectPower(h, control, true);
  expectOrdinaryRelease(h);
});

it("the power control follows browser suspension without treating it as power-off", async () => {
  const h = setup(), control = await powerControls(h);
  await act(async () => { await h.context.suspend(); });
  expect(control.result.current.isInitialized).toBe(false);
  expect(useSynthStore.getState().audioContext.isReady).toBe(true);
  await act(async () => { await h.context.resume(); });
  expectPower(h, control, true);
  expectOrdinaryRelease(h);
});

it.each([
  { name: "off then on", requests: ["off", "on"], refused: false, on: true },
  { name: "refused off then on", requests: ["off", "on"], refused: true, on: true },
  { name: "off, on, off", requests: ["off", "on", "off"], refused: false, on: false },
  { name: "refused off, on, off", requests: ["off", "on", "off"], refused: true, on: false },
])("the latest request wins when a slow suspension settles late: $name", async ({ requests, refused, on }) => {
  const h = setup(), control = await powerControls(h), suspend = h.context.suspend.bind(h.context);
  let settle!: () => void;
  const settled = new Promise<void>(resolve => { settle = resolve; });
  const settleLate = async () => { await settled; if (refused) await refuseSuspension(); else await suspend(); };
  vi.mocked(h.context.suspend).mockImplementationOnce(settleLate);
  await act(async () => {
    const transitions = requests.map(request => request === "off" ? control.result.current.onDispose() : control.result.current.onInitialize());
    settle();
    await Promise.all(transitions);
  });
  expectPower(h, control, on);
  if (!on) await switchPower(h, () => control.result.current.onInitialize());
  expectOrdinaryRelease(h);
});

// Compare a gliding voice with a steady reference receiving the same tuning
// gesture. Their ratio removes the implementation's tuning smoothing curve;
// the underlying linear-Hz glide must retain its original progress/deadline.
for (const control of ["master", "oscillator"] as const) for (const semitones of [-1, 1]) for (const editMs of [500, 1999]) {
  regression(`#9 ${control} ${semitones > 0 ? "+" : ""}${semitones} tuning at glide ${editMs}ms preserves its trajectory and deadline`, () => {
    const moving = setup(), reference = setup();
    moving.patch({ glideOn: true });
    moving.attack("A4"); reference.attack("A4"); moving.advance(5); reference.advance(5);
    const start = moving.context.currentTime;
    moving.attack("A5"); reference.attack("A4");
    moving.advance(editMs); reference.advance(editMs);
    const a = moving.oscillators[0], b = reference.oscillators[0];
    const now = moving.context.currentTime, deadline = start + 2;
    const gate = [...moving.gain.calls], graph = [...moving.graphEvents];
    const before = moving.pitch(a);
    expect(before).toBeCloseTo(440 + 440 * editMs / 2000, 10);
    expect(reference.pitch(b)).toBe(440);
    moving.patch(control === "master" ? { masterTune: createMasterTuneRange(semitones) }
      : { oscillator1: { ...useSynthStore.getState().oscillator1, frequency: createFrequencyRange(semitones) } });
    const factor = 2 ** (semitones / 12);
    defect(() => {
      expect(reference.pitch(b, now + .003), "tuning must sound live with the wheel stationary").toBeCloseTo(440 * factor, 10);
      expect(moving.pitch(a, now), "tuning must not introduce an instantaneous pitch discontinuity").toBeCloseTo(before, 10);
      // Include both sides of the original deadline, even when the 3ms
      // tuning transition extends beyond the last millisecond of the glide.
      const observations = [now, now + .003, deadline, deadline + .0005, deadline + .003];
      if (editMs === 500) observations.push(start + 1, start + 1.5);
      for (const time of observations.filter(time => time >= now)) {
        const progress = Math.min(1, (time - start) / 2);
        expect(moving.pitch(a, time) / reference.pitch(b, time), `original glide progress at ${time - start}s`).toBeCloseTo(1 + progress, 10);
      }
      expect(moving.gain.calls).toEqual(gate); expect(moving.graphEvents).toEqual(graph);
      expect(moving.pitch(a, Math.max(deadline, now + .003))).toBeCloseTo(880 * factor, 10);
    });
  });
}

regression("#2 repeated interrupted bend gestures preserve glide under nonzero modulation", () => {
  const h = setup(); h.patch({ glideOn: true, oscillatorModulationOn: true, modWheel: createModWheelRange(100) });
  h.attack("A4"); h.advance(32); h.attack("A5"); h.advance(500);
  const node = h.oscillators[0], start = h.context.currentTime - .5, deadline = start + 2;
  expect(h.pitch(node)).toBeCloseTo(550 * 2 ** (150 / 1200), 10);
  const graph = [...h.graphEvents], gate = [...h.gain.calls];
  h.patch({ pitchWheel: createPitchWheelRange(75) }); h.advance(1);
  const interrupted = h.pitch(node);
  h.patch({ pitchWheel: createPitchWheelRange(25) });
  expect(h.pitch(node), "second bend must start from the effective scheduled pitch").toBeCloseTo(interrupted, 10);
  h.advance(3);
  defect(() => {
    expect(h.pitch(node), "combined bend/modulation must retain the glide").toBeCloseTo((440 + 220 * (h.context.currentTime - start)) * 2 ** (50 / 1200), 10);
    h.patch({ pitchWheel: createPitchWheelRange(50) }); h.advance(3);
    expect(h.pitch(node)).toBeCloseTo((440 + 220 * (h.context.currentTime - start)) * 2 ** (150 / 1200), 10);
    expect(h.pitch(node, deadline)).toBeCloseTo(880 * 2 ** (150 / 1200), 10);
    h.patch({ oscillatorModulationOn: false }); h.advance(3);
    expect(h.pitch(node)).toBeCloseTo(440 + 220 * (h.context.currentTime - start), 10);
    expect(h.graphEvents).toEqual(graph); expect(h.gain.calls).toEqual(gate);
  });
});


regression("#3 moving depth preserves the phase of a time-varying modulation signal", () => {
  // Positive offset prevents a legitimate zero crossing from being mistaken
  // for a registration gap; the varying part detects a phase reset/frozen source.
  const signal = (time: number) => .75 + .25 * Math.sin(2 * Math.PI * 5 * time);
  const h = setup({ signal });
  h.patch({ oscillatorModulationOn: true, modWheel: createModWheelRange(100) });
  h.attack(); h.advance(32);
  const node = h.oscillators[0];
  expect(h.computed(node.detune)).toBeGreaterThan(0);
  const observations: number[] = [];
  for (const depth of [90, 80, 70, 60]) {
    h.patch({ modWheel: createModWheelRange(depth) });
    for (let i = 0; i < 8; i++) { h.advance(1); observations.push(h.computed(node.detune)); }
  }
  h.advance(32);
  // One existing 16ms sample-and-hold interval bounds source staleness. It is
  // a source sampling contract, not new smoothing or arbitrary timing slack.
  const now = h.context.currentTime;
  const candidates = Array.from({ length: 17 }, (_, ms) => 54 * signal(now - ms / 1000));
  defect(() => {
    expect(observations.every(value => value > 0), "time-varying source must not be blanked by depth edits").toBe(true);
    expect(h.computed(node.detune)).toBeGreaterThanOrEqual(Math.min(...candidates));
    expect(h.computed(node.detune), "source phase must continue at the existing sample cadence").toBeLessThanOrEqual(Math.max(...candidates));
  });
});

const voiceKeys = ["oscillator1", "oscillator2", "oscillator3"] as const;
const tuningControls = ["masterTune", ...voiceKeys] as const;
type TuningControl = typeof tuningControls[number];

function tuningPatch(control: TuningControl, semitones: number) {
  return control === "masterTune" ? { masterTune: createMasterTuneRange(semitones) }
    : { [control]: { ...useSynthStore.getState()[control], frequency: createFrequencyRange(semitones) } };
}
// Every knob starts at a different value, so a voice that follows the wrong
// knob, or applies one twice, cannot land on the expected pitch by accident.
function distinctTuning() {
  return { ...tuningPatch("masterTune", 2), ...tuningPatch("oscillator1", 3),
    ...tuningPatch("oscillator2", -7), ...tuningPatch("oscillator3", 5) };
}
function expectVoices(h: ReturnType<typeof setup>, noteHz: number, message: string) {
  const state = useSynthStore.getState();
  voiceKeys.forEach((key, index) => expect(h.pitch(h.oscillators[index]), `${message}: ${key}`)
    .toBeCloseTo(noteHz * 2 ** ((state.masterTune + state[key].frequency) / 12), 10));
}
const a4 = 440, b4 = 440 * 2 ** (2 / 12); // Concert-pitch 8-foot reference.

describe("tuning is applied exactly once to each note", () => {
  it.each(tuningControls.flatMap(control => ["before mount", "while idle"].map(when => [control, when] as const)))(
    "%s preset %s sounds on the first and later notes", (control, when) => {
      const preset = { ...distinctTuning(), ...tuningPatch(control, -4) };
      if (when === "before mount") useSynthStore.setState(preset);
      const h = setup();
      if (when === "while idle") h.patch(preset);
      h.attack("A4"); h.advance(5); expectVoices(h, a4, "first note");
      h.attack("B4"); h.advance(3); expectVoices(h, b4, "next note");
    });

  it.each(tuningControls)("%s edits carry into later notes, released notes and glides", control => {
    const h = setup(); h.patch(distinctTuning());
    h.attack("A4"); h.advance(5);
    h.patch(tuningPatch(control, -4)); h.advance(10);
    h.attack("B4"); h.advance(3); expectVoices(h, b4, "note after a held edit");
    h.release(); h.patch(tuningPatch(control, 1)); h.advance(10);
    h.attack("A4"); h.advance(3); expectVoices(h, a4, "note after a released edit");
    h.patch({ glideOn: true, ...tuningPatch(control, 6) }); h.advance(10);
    h.attack("B4"); h.advance(2000); expectVoices(h, b4, "glided note");
  });
});

it("modulation reaches all three voices at every depth without moving their tuning", () => {
  const h = setup(); h.patch({ ...distinctTuning(), oscillatorModulationOn: true, modWheel: createModWheelRange(100) });
  h.attack("A4"); h.advance(32); expectVoices(h, a4 * 2 ** (150 / 1200), "full depth");
  h.patch({ modWheel: createModWheelRange(50) }); h.advance(32); expectVoices(h, a4 * 2 ** (37.5 / 1200), "half depth");
  h.attack("B4"); h.advance(32); expectVoices(h, b4 * 2 ** (37.5 / 1200), "next note");
  h.patch({ oscillatorModulationOn: false }); h.advance(32); expectVoices(h, b4, "modulation off");
});

for (const control of tuningControls) {
  regression(`#9 live ${control} edit retunes exactly the voices it controls`, () => {
    const h = setup(); h.patch(distinctTuning());
    h.attack("A4"); h.advance(5); expectVoices(h, a4, "before the edit");
    const gate = [...h.gain.calls], graph = [...h.graphEvents];
    h.patch(tuningPatch(control, -4)); h.advance(3);
    defect(() => {
      expectVoices(h, a4, "live edit");
      h.patch(tuningPatch(control, 6)); h.advance(3); expectVoices(h, a4, "second live edit");
      expect(h.gain.calls).toEqual(gate); expect(h.graphEvents).toEqual(graph);
    });
  });

  regression(`#9 interrupted ${control} edits stay continuous on steady and gliding notes`, () => {
    const moving = setup(), steady = setup();
    moving.patch({ ...distinctTuning(), glideOn: true });
    moving.attack("A4"); steady.attack("A4"); moving.advance(5); steady.advance(5);
    const start = moving.context.currentTime, deadline = start + 2;
    moving.attack("A5"); steady.attack("A4"); moving.advance(500); steady.advance(500);
    const pitches = (h: typeof steady, time?: number) => h.oscillators.map(node => h.pitch(node, time));
    const affected = voiceKeys.flatMap((key, index) => control === "masterTune" || control === key ? [index] : []);
    const state = useSynthStore.getState();
    const original = control === "masterTune" ? state.masterTune : state[control].frequency;
    const before = pitches(steady);

    moving.patch(tuningPatch(control, original + 1)); moving.advance(1); steady.advance(1);
    const now = moving.context.currentTime, held = pitches(steady), heldMoving = pitches(moving);
    moving.patch(tuningPatch(control, original - 1));
    defect(() => {
      for (const index of affected) {
        const firstEdit = 12 * Math.log2(held[index] / before[index]);
        expect(firstEdit, "first edit must be under way when interrupted").toBeGreaterThan(0.001);
        expect(firstEdit, "first edit must be smoothed, not stepped").toBeLessThan(0.999);
        expect(pitches(steady, now)[index], "second edit must start from the sounding pitch").toBeCloseTo(held[index], 10);
        expect(pitches(moving, now)[index], "second edit must start from the gliding pitch").toBeCloseTo(heldMoving[index], 10);
        const target = before[index] * 2 ** (-1 / 12);
        const progress = Array.from({ length: 13 }, (_, step) =>
          (pitches(steady, now + step / 4000)[index] - held[index]) / (target - held[index]));
        progress.slice(1).forEach((value, step) => expect(value - progress[step]).toBeGreaterThanOrEqual(-1e-9));
        expect(progress[4]).toBeGreaterThan(0.001); expect(progress[8]).toBeLessThan(0.999);
        expect(progress[12]).toBeCloseTo(1, 9);
      }
      for (const time of [now + 0.003, start + 1, deadline, deadline + 0.5]) {
        const progress = Math.min(1, (time - start) / 2);
        pitches(moving, time).forEach((pitch, index) => expect(pitch / pitches(steady, time)[index],
          `glide progress at ${time - start}s`).toBeCloseTo(1 + progress, 10));
      }
      before.forEach((pitch, index) => {
        if (!affected.includes(index)) expect(pitches(steady, now + 0.003)[index], "other voices keep their tuning").toBeCloseTo(pitch, 10);
      });
    });
  });
}

it.each(tuningControls.flatMap(control => ["attack", "sustain", "release"].map(phase => [control, phase] as const)))(
  "live %s during %s preserves gate, ownership and other voices", (control, phase) => {
    const h = setup(); h.patch(distinctTuning());
    act(() => h.result.current.synth.noteOn?.("A4", "pointer")); h.advance(32);
    if (phase !== "attack") h.advance(2000);
    if (phase === "release") { act(() => h.result.current.synth.noteOff?.("A4", "pointer")); h.advance(20); }
    const gate = [...h.gain.calls], graph = [...h.graphEvents], owner = useSynthStore.getState().activeKeys;
    const before = h.oscillators.map(node => h.pitch(node));
    expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
    const state = useSynthStore.getState(), old = control === "masterTune" ? state.masterTune : state[control].frequency;
    h.patch(tuningPatch(control, old + 1)); h.advance(3);
    h.oscillators.forEach((node, index) => expect(h.pitch(node)).toBeCloseTo(before[index] *
      (control === "masterTune" || control === voiceKeys[index] ? 2 ** (1 / 12) : 1), 10));
    expect(h.gain.calls).toEqual(gate); expect(h.graphEvents).toEqual(graph);
    expect(useSynthStore.getState().activeKeys).toBe(owner);
    if (phase !== "release") act(() => h.result.current.synth.noteOff?.("A4", "pointer"));
    h.advance(1000); expect(h.gain.at(h.context.currentTime)).toBe(0);
  });

it.each(tuningControls.flatMap(control => [500, 1999].map(time => [control, time] as const)))(
  "%s tuning during descending glide at %sms keeps its old deadline", (control, milliseconds) => {
    const h = setup(), reference = setup(); h.patch({ ...distinctTuning(), glideOn: true });
    h.attack("A5"); reference.attack("A5"); h.advance(5); reference.advance(5);
    const start = h.context.currentTime, deadline = start + 2;
    h.attack("A4"); reference.attack("A5"); h.advance(milliseconds); reference.advance(milliseconds);
    const state = useSynthStore.getState(), old = control === "masterTune" ? state.masterTune : state[control].frequency;
    h.patch(tuningPatch(control, old - 1));
    for (const time of [h.context.currentTime + .003, deadline, deadline + .003]) {
      h.oscillators.forEach((node, index) => expect(h.pitch(node, time) / reference.pitch(reference.oscillators[index], time))
        .toBeCloseTo(1 - Math.min(1, (time - start) / 2) / 2, 10));
    }
  });


it.each((["pointer", "keyboard", "midi"] as const).flatMap(source => [false, true].flatMap(modulation => [false, true].flatMap(glide => [1, 2, 3].map(tracking => [source, glide, tracking, modulation] as const)))))(
  "filter note payload: %s, glide %s, tracking %s, modulation %s", (source, glide, tracking, modulation) => {
    const h = setup({ filter: true });
    h.patch({ filterModulationOn: modulation, glideOn: glide, keyboardControl1: tracking !== 2, keyboardControl2: tracking !== 1 });
    const weight = tracking === 1 ? 1 / 3 : tracking === 2 ? 2 / 3 : 1;
    const cutoff = (semitones: number) => {
      const offset = semitones / 12 * weight;
      return calculateKeyboardControlledCutoff(useSynthStore.getState().filterCutoff, offset * (1 + Math.abs(offset) * .25));
    };
    const on = (note: string, midi: number) => source === "midi" ? h.midi(0x90, midi) : act(() => h.result.current.synth.noteOn?.(note, source));
    const off = (note: string, midi: number) => source === "midi" ? h.midi(0x80, midi) : act(() => h.result.current.synth.noteOff?.(note, source));
    const last = (semitones: number) => {
      const calls = vi.mocked(h.filter!.port.postMessage).mock.calls.map(([message]) => message).filter(message => message.envelopeAttack);
      expect(calls[calls.length - 1]?.noteOctaves, "owned unweighted octave payload").toBeCloseTo(semitones / 12, 12);
      return calls[calls.length - 1]?.envelopeAttack.startCutoff;
    };
    on("G4", 67); expect(last(7), "first note tracking").toBe(cutoff(7));
    const graph = [...h.graphEvents];
    on("C5", 72); expect(last(12), "overlap/legato tracking").toBe(cutoff(12));
    off("C5", 72); expect(last(7), "handback tracking").toBe(cutoff(7));
    act(() => h.result.current.synth.noteOn?.("A4", source === "pointer" ? "keyboard" : "pointer"));
    expect(last(9), "cross-source priority tracking").toBeCloseTo(cutoff(9), 10);
    off("G4", 67); // Non-active owner release must not retrigger either envelope.
    expect(filterAttackCutoffs(h)).toHaveLength(4);
    act(() => h.result.current.synth.noteOff?.("A4", source === "pointer" ? "keyboard" : "pointer"));
    on("G4", 67); expect(last(7), "retrigger tracking").toBe(cutoff(7));
    expect(filterAttackCutoffs(h)).toHaveLength(5);
    const attacks = vi.mocked(h.filter!.port.postMessage).mock.calls.flatMap(([m]) => m.envelopeAttack ? [m.envelopeAttack] : []);
    for (const attack of attacks) {
      expect(attack.attackTime).toBe(Math.max(.005, mapEnvelopeTime(useSynthStore.getState().filterAttack)));
      expect(attack.decayTime).toBe(Math.max(.02, mapEnvelopeTime(useSynthStore.getState().filterDecay)));
      expect(attack.sustainLevel).toBe(Math.max(.01, useSynthStore.getState().filterSustain / 10));
    }
    expect(h.graphEvents).toEqual(graph); expect(h.running.size).toBe(3); expect(h.runningControls.size).toBe(3);
    off("G4", 67); h.advance(3000); expect(h.gain.at(h.context.currentTime)).toBe(0);
  });


it.each((["pointer", "keyboard", "midi"] as const).flatMap(source => [false, true].map(glide => [source, glide] as const)))(
  "zero-contour owned tracking: %s, glide %s", (source, glide) => {
    const h = setup({ filter: true });
    h.patch({ glideOn: glide, filterContourAmount: createFilterContourRange(0), activeKeys: "G4" });
    const on = (note: string, midi: number) => source === "midi" ? h.midi(0x90, midi) : act(() => h.result.current.synth.noteOn?.(note, source));
    const off = (note: string, midi: number) => source === "midi" ? h.midi(0x80, midi) : act(() => h.result.current.synth.noteOff?.(note, source));
    const packets = () => vi.mocked(h.filter!.port.postMessage).mock.calls.map(([message]) => message);
    on("C5", 72);on("A4", 69);off("A4", 69);
    const offsets = packets().flatMap(message => message.noteTracking ? [message.noteTracking.octaves] : []);
    expect(offsets).toHaveLength(3);
    [1, .75, 1].forEach((value, index) => expect(offsets[index]).toBeCloseTo(value, 12));
    expect(packets().some(message => message.envelopeAttack)).toBe(false);
    off("C5", 72);
    expect(packets().filter(message => message.envelopeRelease)).toHaveLength(1);
  }
);

it("unsupported viewport rejects initialization before allocating an AudioContext", async () => {
  vi.mocked(window.matchMedia).mockReturnValue({ ...window.matchMedia(""), matches: true });
  const constructor = vi.mocked(globalThis.AudioContext);
  constructor.mockClear();
  const control = renderHook(useAudioContextManagement, { wrapper: ({ children }) => createElement(ToastContext.Provider, { value: { showToast: vi.fn(), closeToast: vi.fn(), removeToast: vi.fn(), setPresentationPaused: vi.fn() } }, children) });
  await act(async () => { await control.result.current.initialize(); });
  expect(constructor).not.toHaveBeenCalled();
  expect(control.result.current.audioContext).toBeNull();
});

it("unsupported viewport rejects a stale power-on request for the retained context", async () => {
  const h = setup(), control = await powerControls(h);
  await switchPower(h, () => control.result.current.onDispose());
  vi.mocked(h.context.resume).mockClear();
  vi.mocked(window.matchMedia).mockReturnValue({ ...window.matchMedia(""), matches: true });
  await act(async () => { await control.result.current.onInitialize(); });
  expect(h.context.resume).not.toHaveBeenCalled();
  expect(h.context.state).toBe("suspended");
});
