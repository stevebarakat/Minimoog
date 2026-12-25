import { useEffect, useLayoutEffect } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keyboard } from "@/components/Keyboard/Keyboard";
import { useMidiHandling } from "@/components/Keyboard/hooks";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useSynthStore } from "@/store/synthStore";
import { createFilterCutoffRange, createFrequencyRange, createGlideTimeRange, createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createMockStore, customRender } from "@/test/testHelpers";
import type { SimpleSynthObject } from "@/types/audio";
import { calculateKeyboardControlledCutoff } from "@/utils/core";
import { notifyInstrumentPowerOff, notifyInstrumentPowerOn } from "@/utils/audioPowerLifecycle";
import { useCoreAudioNodes } from "../useCoreAudioNodes";
import { useEnvelopes } from "../useEnvelopes";
import { useFilterEnvelope } from "../useFilterEnvelope";
import { useModulationManager } from "../useModulationManager";

vi.unmock("@/store/synthStore");
vi.mock("@vercel/analytics", () => ({ track: vi.fn() }));

type Audio = ReturnType<typeof recordingAudioContext>;
type Stage = { audio: Audio | null; filter: AudioWorkletNode | null };
type Commit = { synth: SimpleSynthObject; vca: GainNode | null };
type MidiInput = { onmidimessage: ((event: { data: Uint8Array }) => void) | null; id: string; name: string; type: "input"; state: "connected" };

class Worklet { port = { postMessage: vi.fn() }; }
const standardWaves = () => { throw new Error("Fixture uses standard waves"); };

let mountEffectRuns = 0;
function Instrument({ audio, filter, onCommit }: Stage & { onCommit: { current: ((commit: Commit) => void) | null } }) {
  const context = audio?.context ?? null;
  const { activeKeys, setActiveKeys } = useSynthStore();
  const core = useCoreAudioNodes(context);
  const modulation = useModulationManager(context);
  const { setModSignalFunction } = modulation;
  useEffect(() => setModSignalFunction(() => 1), [setModSignalFunction]);
  const config = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
    oscillatorKey, detuneCents: 0, volumeBoost: 1, oscillatorModulation: modulation,
    createOscillator: (params: Parameters<typeof createBaseOscillator>[0], target?: AudioNode) => createBaseOscillator(params, standardWaves, target),
  });
  const osc1 = useOscillatorFactory(context, core.mixerNode, config("oscillator1"));
  const osc2 = useOscillatorFactory(context, core.mixerNode, config("oscillator2"));
  const osc3 = useOscillatorFactory(context, core.mixerNode, config("oscillator3"));
  const filterEnvelope = useFilterEnvelope({ audioContext: context, filterNode: filter });
  const synth = useEnvelopes({ audioContext: context, loudnessEnvelopeGain: core.loudnessEnvelopeGain, osc1, osc2, osc3, filterNode: filter, filterEnvelope });
  useMidiHandling(synth, false);
  useEffect(() => { mountEffectRuns++; }, []);
  // Runs between a commit and its passive effects, where native input can land.
  useLayoutEffect(() => onCommit.current?.({ synth, vca: core.loudnessEnvelopeGain }));
  const active = typeof activeKeys === "string" ? activeKeys : activeKeys?.note ?? null;
  return <Keyboard synth={synth} activeKeys={active} octaveRange={{ min: 3, max: 5 }}
    onKeyDown={setActiveKeys} onKeyUp={note => { if (note === active) setActiveKeys(null); }} />;
}

const unison = { frequency: createFrequencyRange(0), range: "8", enabled: true } as const;
const midiInput: MidiInput = { onmidimessage: null, id: "input", name: "Test input", type: "input", state: "connected" };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("AudioWorkletNode", Worklet);
  midiInput.onmidimessage = null;
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue({ inputs: new Map([["input", midiInput]]), onstatechange: null });
  const state = createMockStore({ glideOn: false, glideTime: createGlideTimeRange(10), osc3Control: true, decaySwitchOn: true,
    filterModulationOn: false, keyboardControl1: true, keyboardControl2: true, filterCutoff: createFilterCutoffRange(-2),
    audioContext: { context: null, isReady: false, error: null },
    setActiveKeys: note => useSynthStore.setState(s => ({ activeKeys: typeof note === "function" ? note(s.activeKeys) : note })) });
  useSynthStore.setState({ ...state, activeKeys: null,
    oscillator1: { ...state.oscillator1, ...unison }, oscillator2: { ...state.oscillator2, ...unison }, oscillator3: { ...state.oscillator3, ...unison } });
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
});

const A4 = 440;
const pitchOf = (midi: number) => A4 * 2 ** ((midi - 69) / 12) / 2; // 8' footage plays at half the note.
const trackedCutoff = (midi: number) => {
  const offset = (midi - 60) / 12;
  return calculateKeyboardControlledCutoff(-2, offset * (1 + Math.abs(offset) * .25));
};

async function start(strict = false) {
  const audio = recordingAudioContext();
  const onCommit: { current: ((commit: Commit) => void) | null } = { current: null };
  const latest: { current: Commit | null } = { current: null };
  let stage: Stage = { audio: null, filter: null };
  const element = () => <Instrument {...stage} onCommit={onCommit} />;
  onCommit.current = commit => { latest.current = commit; };
  mountEffectRuns = 0;
  // React replays mount effects only when StrictMode is at the root, outside
  // every provider; a nested StrictMode would silently test nothing extra.
  const view = customRender(element(), { withToast: true, reactStrictMode: strict });
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(midiInput.onmidimessage).not.toBeNull();
  expect(mountEffectRuns, "mount effect replay").toBe(strict ? 2 : 1);
  const show = (next: Partial<Stage>) => {
    stage = { ...stage, ...next };
    const context = stage.audio?.context ?? null;
    act(() => {
      useSynthStore.setState({ audioContext: { context, isReady: context !== null, error: null } });
      view.rerender(element());
    });
  };
  const send = (status: number, note: number, velocity = 100) => midiInput.onmidimessage!({ data: new Uint8Array([status, note, velocity]) });
  const newFilter = (owner = audio) => new AudioWorkletNode(owner.context, "filter");
  return {
    audio, onCommit, latest, show, newFilter, unmount: view.unmount,
    on: (note: number) => act(() => send(0x90, note)),
    off: (note: number) => act(() => send(0x80, note, 0)),
    send,
    ready: () => { const filter = newFilter(); show({ audio, filter }); return filter; },
    advance: (ms: number, owner = audio) => act(() => owner.advance(ms)),
    gate: (owner = audio) => owner.param(latest.current!.vca!.gain).at(owner.context.currentTime),
    loudnessAttacks: (owner = audio) => owner.param(latest.current!.vca!.gain).calls.filter(call => call.method === "linear" && call.value === 1).length,
    pitches: (owner = audio) => owner.oscillators.map(node => owner.effectivePitch(node)),
  };
}
type Rig = Awaited<ReturnType<typeof start>>;
const messages = (filter: AudioWorkletNode) => vi.mocked(filter.port.postMessage).mock.calls.map(([message]) => message);
const cutoffs = (filter: AudioWorkletNode) => messages(filter).flatMap(message => message.envelopeAttack ? [message.envelopeAttack.startCutoff] : []);
const releases = (filter: AudioWorkletNode) => messages(filter).filter(message => message.envelopeRelease).length;
const activeNote = () => useSynthStore.getState().activeKeys;
function expectSounding(rig: Rig, midi: number, note: string, owner = rig.audio) {
  rig.advance(5, owner);
  for (const pitch of rig.pitches(owner)) expect(pitch, `${note} pitch`).toBeCloseTo(pitchOf(midi), 9);
  rig.advance(100, owner);
  expect(rig.gate(owner), `${note} gate`).toBeGreaterThan(0);
  expect(activeNote()).toBe(note);
}
function expectSilent(rig: Rig, owner = rig.audio) {
  rig.advance(3000, owner);
  expect(rig.gate(owner)).toBe(0);
  expect(activeNote()).toBeNull();
}
const qwerty = (on: boolean) => (on ? fireEvent.keyDown : fireEvent.keyUp)(window, { key: "g", code: "KeyG" });
const pointer = (on: boolean, note = "E4") => (on ? fireEvent.pointerDown : fireEvent.pointerUp)(screen.getByTestId(`key-${note}`));

describe("MIDI held before readiness", () => {
  it.each([false, true])("sounds a held note once at readiness and releases it (root StrictMode %s)", async strict => {
    const rig = await start(strict);
    rig.on(67);
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(67)]);
    expect(rig.loudnessAttacks()).toBe(1);
    expectSounding(rig, 67, "G4");
    expect(rig.audio.running.size).toBe(3); expect(rig.audio.runningControls.size).toBe(3);
    rig.off(67);
    expect(releases(filter)).toBe(1);
    expectSilent(rig);
  });

  it.each([0x80, 0x90])("never sounds a note released before readiness (status %i, velocity 0)", async status => {
    const rig = await start();
    rig.on(67); act(() => rig.send(status, 67, 0));
    const filter = rig.ready();
    rig.advance(300);
    expect(messages(filter)).toEqual([]);
    expect(rig.loudnessAttacks()).toBe(0);
    expectSilent(rig);
  });

  it("plays only the last held note, then hands back through every still-held owner", async () => {
    const rig = await start();
    rig.on(60); rig.on(64); rig.on(72); rig.on(67);
    rig.off(64); // Released early: skipped by every later handback.
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(67)]);
    expect(rig.loudnessAttacks()).toBe(1);
    expectSounding(rig, 67, "G4");
    const graph = [...rig.audio.graphEvents];
    rig.off(67); expectSounding(rig, 72, "C5");
    rig.off(72); expectSounding(rig, 60, "C4");
    expect(cutoffs(filter)).toEqual([67, 72, 60].map(trackedCutoff));
    expect(releases(filter)).toBe(0);
    expect(rig.audio.graphEvents).toEqual(graph);
    rig.off(60); expectSilent(rig);
  });

  it("hands back before readiness and replays the note that is owned by then", async () => {
    const rig = await start();
    rig.on(60); rig.on(72); rig.off(72);
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(60)]);
    expectSounding(rig, 60, "C4");
    rig.off(60); expectSilent(rig);
  });

  it("starts at the held pitch without gliding, then glides on handback", async () => {
    const rig = await start();
    act(() => useSynthStore.setState({ glideOn: true }));
    rig.on(60); rig.on(72); rig.ready();
    expectSounding(rig, 72, "C5");
    rig.off(72); rig.advance(1000); // Half of the selected 2 s glide.
    for (const pitch of rig.pitches()) expect(pitch).toBeCloseTo((pitchOf(72) + pitchOf(60)) / 2, 9);
    rig.advance(1000);
    for (const pitch of rig.pitches()) expect(pitch).toBeCloseTo(pitchOf(60), 9);
  });

  it("replays with the current tuning, bend and modulation", async () => {
    const rig = await start();
    rig.on(67);
    act(() => useSynthStore.setState({ masterTune: createMasterTuneRange(1), pitchWheel: createPitchWheelRange(75),
      oscillatorModulationOn: true, modWheel: createModWheelRange(100) }));
    rig.ready(); rig.advance(40);
    for (const pitch of rig.pitches()) expect(pitch).toBeCloseTo(pitchOf(68) * 2 ** ((100 + 150) / 1200), 9);
  });

  it("gives muted OSC3 the replayed note, so enabling it joins at the correct pitch", async () => {
    const rig = await start();
    act(() => useSynthStore.setState({ osc3Control: false }));
    rig.on(67); const filter = rig.ready(); rig.advance(100);
    const osc3 = rig.audio.oscillators[2];
    const mixerGain = [...rig.audio.edges.get(osc3)!][0] as GainNode;
    const level = () => rig.audio.param(mixerGain.gain).at(rig.audio.context.currentTime);
    expect(level()).toBe(0);
    expect(rig.audio.effectivePitch(osc3)).toBeCloseTo(pitchOf(67), 9);
    const writes = rig.audio.oscillators.map(node => rig.audio.param(node.frequency).calls.length);
    act(() => useSynthStore.setState({ osc3Control: true })); rig.advance(20);
    expect(level()).toBeGreaterThan(0);
    expect(rig.audio.effectivePitch(osc3)).toBeCloseTo(pitchOf(67), 9);
    expect(rig.audio.oscillators.map(node => rig.audio.param(node.frequency).calls.length)).toEqual(writes);
    expect(cutoffs(filter)).toHaveLength(1); expect(rig.loudnessAttacks()).toBe(1);
  });
});

describe("filter readiness after the first graph", () => {
  it.each([false, true])("sends the owned note once, and never a stale one (modulation %s)", async modulation => {
    const rig = await start();
    act(() => useSynthStore.setState({ filterModulationOn: modulation }));
    rig.on(60); rig.on(72); rig.show({ audio: rig.audio });
    expectSounding(rig, 72, "C5"); // Pitch and gate do not wait for the filter.
    rig.off(72);
    const filter = rig.newFilter(); rig.show({ filter });
    if (modulation) { rig.advance(199); expect(messages(filter)).toEqual([]); rig.advance(1); }
    expect(cutoffs(filter)).toEqual([trackedCutoff(60)]);
    rig.advance(500); expect(cutoffs(filter)).toHaveLength(1);
    rig.off(60); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("sends nothing if the note ends while the filter still loads", async () => {
    const rig = await start();
    rig.on(67); rig.show({ audio: rig.audio }); rig.off(67);
    const filter = rig.newFilter(); rig.show({ filter }); rig.advance(500);
    expect(messages(filter)).toEqual([]); expectSilent(rig);
  });
});

describe("ownership across sources", () => {
  it.each(["qwerty", "pointer"] as const)("hands %s back to MIDI held since before readiness", async source => {
    const rig = await start();
    const input = source === "qwerty" ? qwerty : pointer;
    const [midi, note] = source === "qwerty" ? [67, "G4"] as const : [64, "E4"] as const;
    rig.on(60); const filter = rig.ready();
    input(true); expectSounding(rig, midi, note);
    input(false); expectSounding(rig, 60, "C4");
    expect(cutoffs(filter)).toEqual([60, midi, 60].map(trackedCutoff));
    rig.off(60); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("keeps same-pitch MIDI, pointer and QWERTY owners separate", async () => {
    const rig = await start();
    rig.on(67); const filter = rig.ready();
    expectSounding(rig, 67, "G4"); // Audible from MIDI alone, before the others join.
    qwerty(true); pointer(true, "G4");
    rig.off(67); pointer(false, "G4");
    expect(releases(filter)).toBe(0); expectSounding(rig, 67, "G4");
    qwerty(false); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("orders sources recorded before readiness and forgets the released one", async () => {
    const rig = await start();
    rig.on(60);
    act(() => { rig.latest.current!.synth.noteOn?.("G4", "keyboard"); });
    act(() => { rig.latest.current!.synth.noteOn?.("C5", "pointer"); });
    act(() => { rig.latest.current!.synth.noteOff?.("C5", "pointer"); });
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(67)]); expectSounding(rig, 67, "G4");
    act(() => { rig.latest.current!.synth.noteOff?.("G4", "keyboard"); });
    expectSounding(rig, 60, "C4"); rig.off(60); expectSilent(rig);
  });

  it("still ignores on-screen and QWERTY presses while the instrument is not ready", async () => {
    const rig = await start();
    qwerty(true); pointer(true);
    expect(activeNote()).toBeNull();
    const filter = rig.ready(); rig.advance(300);
    expect(messages(filter)).toEqual([]);
    qwerty(false); pointer(false); expectSilent(rig);
  });
});

describe("input between a graph commit and its activation", () => {
  const during = (rig: Rig, action: () => void) => {
    let done = false;
    rig.onCommit.current = commit => {
      rig.latest.current = commit;
      if (!commit.vca || done) return;
      done = true; action();
    };
  };
  const key = (type: string) => screen.getByTestId("key-E4").dispatchEvent(new MouseEvent(type, { bubbles: true }));

  it("keeps a pointer note pressed in that window and sounds it once", async () => {
    const rig = await start();
    during(rig, () => key("pointerdown"));
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(64)]); expect(rig.loudnessAttacks()).toBe(1);
    expectSounding(rig, 64, "E4");
    pointer(false); expectSilent(rig);
  });

  it("does not leave a note stuck when its release lands in that window", async () => {
    const rig = await start();
    act(() => { rig.latest.current!.synth.noteOn?.("E4", "pointer"); });
    during(rig, () => { rig.latest.current!.synth.noteOff?.("E4", "pointer"); });
    const filter = rig.ready(); rig.advance(300);
    expect(messages(filter)).toEqual([]); expect(rig.loudnessAttacks()).toBe(0); expectSilent(rig);
  });
});

describe("graph replacement", () => {
  it("drops notes owned by a retired graph and ignores its stale callbacks", async () => {
    const rig = await start();
    rig.on(67); rig.ready(); rig.advance(100);
    const stale = rig.latest.current!.synth;
    const next = recordingAudioContext(), filter = rig.newFilter(next);
    rig.show({ audio: next, filter }); rig.advance(300, next);
    expect(rig.audio.running.size).toBe(0); expect(next.running.size).toBe(3);
    expect(messages(filter)).toEqual([]); expect(rig.gate(next)).toBe(0);
    let result: string | null | undefined;
    act(() => { result = stale.noteOn?.("C5", "midi"); });
    expect(result).toBeNull(); expect(messages(filter)).toEqual([]); expect(rig.gate(next)).toBe(0);
    rig.off(67); rig.on(60); // The replacement plays normally and never hands back to the stale C5.
    expectSounding(rig, 60, "C4", next);
    rig.off(60); expectSilent(rig, next);
  });

  it("collects notes again after disposal and replays only those", async () => {
    const rig = await start();
    rig.on(67); rig.ready(); rig.advance(100);
    rig.show({ audio: null, filter: null });
    rig.on(60); rig.on(72); rig.off(72);
    const next = recordingAudioContext(), filter = rig.newFilter(next);
    rig.show({ audio: next, filter });
    expect(cutoffs(filter)).toEqual([trackedCutoff(60)]); expectSounding(rig, 60, "C4", next);
    rig.off(60); expectSilent(rig, next); rig.off(67);
  });

  it("does not replay a held note on a power cycle, which reuses the graph", async () => {
    const rig = await start();
    rig.on(67); const filter = rig.ready(); rig.advance(100);
    const power = (isReady: boolean) => act(() => {
      (isReady ? notifyInstrumentPowerOn : notifyInstrumentPowerOff)(rig.audio.context);
      useSynthStore.setState({ audioContext: { context: rig.audio.context, isReady, error: null } });
    });
    power(false); power(true); rig.advance(300);
    expect(cutoffs(filter)).toHaveLength(1); expect(rig.loudnessAttacks()).toBe(1);
    expectSounding(rig, 67, "G4");
    rig.off(67); expectSilent(rig);
  });

  it("does not replay when parameters change after readiness", async () => {
    const rig = await start();
    rig.on(67); const filter = rig.ready(); rig.advance(50);
    act(() => useSynthStore.setState({ glideOn: true, masterTune: createMasterTuneRange(1), filterCutoff: createFilterCutoffRange(1) }));
    rig.advance(300);
    expect(cutoffs(filter)).toHaveLength(1); expect(rig.loudnessAttacks()).toBe(1);
  });
});
