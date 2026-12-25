import { useEffect, useRef } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createFilterCutoffRange, createFrequencyRange, createGlideTimeRange, createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useMidiMessageHandler } from "@/components/Keyboard/hooks/useMidiMessageHandler";
import type { Note } from "@/types/note";
import { loadStateFromURL } from "@/utils/urlUtils";
import { calculateKeyboardControlledCutoff, mapEnvelopeTime } from "@/utils/core";
import { useFilterEnvelope } from "../useFilterEnvelope";
import { useModulationManager } from "../useModulationManager";
import { useEnvelopes } from "../useEnvelopes";

vi.unmock("@/store/synthStore");

// Nine finding groups were first run as ordinary tests and verified to fail
// at the named behavioral assertions on main c2a21c2. Group #2 now has three
// direction cases, giving eleven verified expected failures in total.
// Product policies for power-off/OSC3/readiness/tuning remain under review.
// Set VOICE_AUDIT_RED=1 to expose each original failure without editing tests.
const regression = process.env.VOICE_AUDIT_RED === "1" ? it : it.fails;

class AuditWorklet {
  port = { postMessage: vi.fn() };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("AudioWorkletNode", AuditWorklet);
  const state = createMockStore({ glideOn: false, osc3Control: true, filterModulationOn: false,
    keyboardControl1: true, keyboardControl2: true, decaySwitchOn: true, filterCutoff: createFilterCutoffRange(-2),
    glideTime: createGlideTimeRange(10),
    setActiveKeys: (note) => useSynthStore.setState((current) => ({ activeKeys: typeof note === "function" ? note(current.activeKeys) : note })),
  });
  state.oscillator3 = { ...state.oscillator3, frequency: createFrequencyRange(0) };
  useSynthStore.setState(state);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState({}, "", "/"); });

function setup(options: { ready?: boolean; renderInitialZero?: boolean; filter?: boolean } = {}) {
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
  const mixer = audio.context.createGain();
  const vca = audio.context.createGain();
  vca.gain.setValueAtTime(0, 0);
  // Other diagnoses start from a rendered zero to isolate them from #1.
  // The startup diagnosis deliberately leaves the first quantum unprocessed.
  if (options.renderInitialZero !== false) {
    audio.advance(Math.ceil(audio.quantumFrames / audio.context.sampleRate * 1000));
  }
  const filter = options.filter ? new AudioWorkletNode(audio.context, "audit") : null;
  const initialProps = { context: options.ready === false ? null : audio.context as AudioContext | null };
  const { result, rerender } = renderHook(({ context }) => {
    const modulation = useModulationManager(context);
    const setSignal = modulation.setModSignalFunction;
    useEffect(() => setSignal(() => 1), [setSignal]);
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
    const pressed = useRef(new Set<string>());
    const active = useRef<Note | null>(null);
    const midi = useMidiMessageHandler({ synthObjRef: synthRef, pressedKeysRef: pressed,
      activeKeysRef: active, setActiveKeysRef: { current: useSynthStore.getState().setActiveKeys },
      pendingMod: { current: null }, pendingPitch: { current: null } });
    return { synth, midi, pressed };
  }, { initialProps });
  return { ...audio, vca, result, filter,
    gain: audio.param(vca.gain),
    advance: (ms: number) => act(() => audio.advance(ms)),
    patch: (state: NonNullable<Parameters<typeof createMockStore>[0]>) => act(() => useSynthStore.setState(state)),
    attack: (note = "A4") => act(() => result.current.synth.triggerAttack(note)),
    release: () => act(() => result.current.synth.triggerRelease()),
    ready: () => rerender({ context: audio.context }),
    midi: (status: number, note: number) => act(() => result.current.midi({ data: new Uint8Array([status, note, 100]) })),
  };
}

regression("#1 first attack starts at the scheduled VCA zero even when the getter is stale", () => {
  const h = setup({ renderInitialZero: false });
  expect(h.gain.value).toBe(1); // Shared model: no special getter override.
  expect(h.gain.at(0)).toBe(0);
  h.attack();
  expect(h.gain.at(0), "first attack cannot overwrite idle zero with the stale default").toBe(0);
});

regression.each([
  { direction: "positive", initial: 50, next: 75 },
  { direction: "negative", initial: 50, next: 25 },
  { direction: "centering", initial: 75, next: 50 },
])("#2 $direction bend during glide preserves its remaining timeline", ({ initial, next }) => {
  const h = setup(); h.patch({ glideOn: true, pitchWheel: createPitchWheelRange(initial) });
  h.attack("A4"); h.advance(5);
  h.attack("A5"); h.advance(500); // One quarter of the selected 2s glide.
  const node = h.oscillators[0];
  const before = h.param(node.frequency).at(h.context.currentTime);
  h.patch({ pitchWheel: createPitchWheelRange(next) });
  h.advance(3); // The implementation's rapid retune, not arbitrary test slack.
  const after = h.param(node.frequency).at(h.context.currentTime) * 2 ** (h.param(node.detune).at(h.context.currentTime) / 1200);
  expect(before).toBeCloseTo(275 * 2 ** ((initial - 50) * 4 / 1200), 10);
  const expected = (220 + 220 * 0.503 / 2) * 2 ** ((next - 50) * 4 / 1200);
  expect(after, "bend must retain the original 2s glide trajectory").toBeCloseTo(expected, 10);
});

regression("#3 moving modulation depth must not repeatedly suppress a nonzero modulation signal", () => {
  const h = setup(); h.patch({ oscillatorModulationOn: true, modWheel: createModWheelRange(100) });
  h.attack(); h.advance(32); // Two complete modulation ticks establish nonzero detune.
  const node = h.oscillators[0];
  expect(h.param(node.detune).at(h.context.currentTime)).toBe(150);
  const levels: number[] = [];
  for (const depth of [90, 80, 70, 60]) {
    h.patch({ modWheel: createModWheelRange(depth) });
    h.advance(8); // Half of the existing 16ms registration interval.
    levels.push(h.param(node.detune).at(h.context.currentTime));
  }
  h.advance(32);
  expect(h.param(node.detune).at(h.context.currentTime)).toBe(54); // Depth 60 eventually applies once edits stop.
  expect(levels.every((value) => value > 0), `nonzero signal/depth was suppressed: ${levels}`).toBe(true);
});

// Candidate immediate-join contract: the confirmed symptom is unmuting at
// stale pitch; waiting silently until the next attack is a product alternative.
regression("#4 enabling OSC3 keyboard control mid-note must not expose its startup pitch", () => {
  const h = setup(); h.patch({ osc3Control: false });
  act(() => h.result.current.synth.noteOn?.("A5", "pointer")); h.advance(5);
  expect(useSynthStore.getState().activeKeys).toBe("A5");
  const node = h.oscillators[2];
  const [gain] = h.edges.get(node)!;
  h.patch({ osc3Control: true }); h.advance(5);
  expect(h.param(h.gains.find((item) => item === gain)!.gain).at(h.context.currentTime)).toBeGreaterThan(0);
  expect(h.param(node.frequency).at(h.context.currentTime) * 2 ** (h.param(node.detune).at(h.context.currentTime) / 1200), "unmuted OSC3 must follow the held A5").toBe(440);
});

regression("#5 overlapping MIDI attack must use the new note's filter keyboard tracking", () => {
  const h = setup({ filter: true });
  h.midi(0x90, 60); // C4, then C5 after React has processed the first note.
  h.midi(0x90, 72);
  const messages = vi.mocked(h.filter!.port.postMessage).mock.calls.map(([data]) => data);
  const attacks = messages.filter((data) => data.envelopeAttack);
  expect(useSynthStore.getState().activeKeys).toBe("C5");
  // One octave = full tracking, enhanced by the existing 1.25 multiplier.
  const expected = calculateKeyboardControlledCutoff(useSynthStore.getState().filterCutoff, 1.25);
  expect(attacks[attacks.length - 1].envelopeAttack.startCutoff, "attack used the previous C4 cutoff").toBe(expected);
});

regression("#6 invalid URL volume is contained instead of escaping the voice update effect", () => {
  const h = setup();
  window.history.replaceState({}, "", "/?osc1_waveform=sawtooth&osc1_freq=0&osc1_range=8&osc1_enabled=true&osc1_volume=bad");
  const invalid = loadStateFromURL();
  expect(Number.isNaN(invalid!.oscillator1!.volume)).toBe(true);
  const gain = h.gains[2].gain; // First voice gain; mixer and VCA precede it.
  const original = gain.setValueAtTime.bind(gain);
  vi.spyOn(gain, "setValueAtTime").mockImplementation((value, time) => {
    if (!Number.isFinite(value)) throw new TypeError("AudioParam value must be finite");
    return original(value, time);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => h.patch(invalid!), "native non-finite parameter error escaped a React effect").not.toThrow();
});

// Suspension freezing automation is native behavior. This candidate contract
// requires a decision about explicit power-off, distinct from still-held notes.
regression("#7 candidate power-off policy: an unheld release tail must not resume after suspension", async () => {
  const h = setup();
  act(() => h.result.current.synth.noteOn?.("A4", "pointer")); h.advance(500);
  act(() => h.result.current.synth.noteOff?.("A4", "pointer")); h.advance(20);
  expect(useSynthStore.getState().activeKeys).toBeNull();
  expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
  await act(async () => { await h.context.suspend(); });
  const pausedTime = h.context.currentTime;
  // Wall time passes while audio time is frozen. No second release is issued:
  // every physical key is already up, unlike the previous browser check.
  act(() => vi.advanceTimersByTime(1000));
  expect(h.context.currentTime).toBe(pausedTime);
  await act(async () => { await h.context.resume(); });
  expect(h.gain.at(h.context.currentTime), "paused release remains positive at resume").toBe(0);
});

regression("#8 MIDI ownership held before context readiness survives a later note's handback", () => {
  const h = setup({ ready: false });
  h.midi(0x90, 60);
  expect([...h.result.current.pressed.current]).toEqual(["C4"]);
  h.ready();
  h.midi(0x90, 72); h.midi(0x80, 72);
  expect([...h.result.current.pressed.current]).toEqual(["C4"]);
  expect(useSynthStore.getState().activeKeys, "voice ledger forgot still-held C4").toBe("C4");
});

regression("#9 a wheel event must not unexpectedly commit a deferred master-tuning change", () => {
  const h = setup(); h.attack(); h.advance(5);
  h.patch({ masterTune: createMasterTuneRange(1) });
  const node = h.oscillators[0];
  const before = h.param(node.frequency).at(h.context.currentTime) * 2 ** (h.param(node.detune).at(h.context.currentTime) / 1200);
  h.patch({ pitchWheel: createPitchWheelRange(51) }); h.advance(3);
  const after = h.param(node.frequency).at(h.context.currentTime) * 2 ** (h.param(node.detune).at(h.context.currentTime) / 1200);
  // This allows either an immediate master-tune policy or a next-note policy,
  // but not committing the extra semitone on this unrelated 4-cent wheel move.
  expect(after / before, "wheel move included an unexpected master-tune jump").toBeCloseTo(2 ** (4 / 1200), 12);
});

type LiveControl = {
  name: string;
  before: NonNullable<Parameters<typeof createMockStore>[0]>;
  after: NonNullable<Parameters<typeof createMockStore>[0]>;
  expectedHz: number;
};
const liveControls: LiveControl[] = [
  { name: "positive bend", before: {}, after: { pitchWheel: createPitchWheelRange(75) }, expectedHz: 220 * 2 ** (100 / 1200) },
  { name: "negative bend", before: {}, after: { pitchWheel: createPitchWheelRange(25) }, expectedHz: 220 * 2 ** (-100 / 1200) },
  { name: "bend centering", before: { pitchWheel: createPitchWheelRange(75) }, after: { pitchWheel: createPitchWheelRange(50) }, expectedHz: 220 },
  { name: "modulation disable", before: { oscillatorModulationOn: true, modWheel: createModWheelRange(100) }, after: { oscillatorModulationOn: false }, expectedHz: 220 },
  { name: "modulation wheel zero", before: { oscillatorModulationOn: true, modWheel: createModWheelRange(100) }, after: { modWheel: createModWheelRange(0) }, expectedHz: 220 },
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
    h.patch(after);
    expect(h.gain.at(now)).toBe(level);
    h.advance(3); // Exact existing bend transition; no extra endpoint slack.
    const node = h.oscillators[0];
    const effectiveHz = h.param(node.frequency).at(h.context.currentTime) *
      2 ** (h.param(node.detune).at(h.context.currentTime) / 1200);
    expect(effectiveHz).toBeCloseTo(expectedHz, 12);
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
