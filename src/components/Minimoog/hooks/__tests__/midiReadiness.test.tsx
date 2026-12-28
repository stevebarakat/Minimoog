import { useEffect, useLayoutEffect, useInsertionEffect } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keyboard } from "@/components/Keyboard/Keyboard";
import { useMidiHandling } from "@/components/Keyboard/hooks";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useSynthStore } from "@/store/synthStore";
import { createFilterCutoffRange, createFrequencyRange, createGlideTimeRange, createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { dispatchPointer as contact } from "@/test/pointerEvents";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createMockStore, customRender } from "@/test/testHelpers";
import type { SimpleSynthObject } from "@/types/audio";
import type { Note } from "@/types/note";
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
type MidiInput = { onmidimessage: ((event: { data: Uint8Array }) => void) | null; id: string; name: string; type: "input"; state: "connected" | "disconnected" };

class Worklet { port = { postMessage: vi.fn() }; }
const standardWaves = () => { throw new Error("Fixture uses standard waves"); };

let mountEffectRuns = 0;
let commitCleanup: (() => void) | null = null;
let acceptanceTrace: Array<{context: AudioContext | null; note: string; result: string | null | undefined}> | null = null;
let committedBridge: SimpleSynthObject | null = null;
function CommitCleanupProbe({ context, synth }: { context: AudioContext | null; synth: SimpleSynthObject }) {
  // Publish the replacement callback without changing state in insertion.
  // A descendant layout cleanup then dispatches a native event synchronously,
  // before the ancestor's cleanup; React's delegated pointer events would be
  // disabled during this phase and would not exercise the ownership race.
  useInsertionEffect(() => { committedBridge = synth; }, [synth]);
  useLayoutEffect(() => () => { commitCleanup?.(); }, [context]);
  return null;
}

function Instrument({ audio, filter, onCommit }: Stage & { onCommit: { current: ((commit: Commit) => void) | null } }) {
  const context = audio?.context ?? null;
  const { activeKeys } = useSynthStore();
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
  if (acceptanceTrace) { const on = synth.noteOn!; synth.noteOn = (note, source) => { const result = on(note, source); acceptanceTrace?.push({ context, note, result }); return result; }; }
  useMidiHandling(synth, false);
  useEffect(() => { mountEffectRuns++; }, []);
  // Runs between a commit and its passive effects, where native input can land.
  useLayoutEffect(() => onCommit.current?.({ synth, vca: core.loudnessEnvelopeGain }));
  const active = typeof activeKeys === "string" ? activeKeys : activeKeys?.note ?? null;
  // Match the application: the source-aware gate owns publication; Keyboard
  // notifications must not write active state again after a rejected cleanup.
  return <><Keyboard synth={synth} activeKeys={active} octaveRange={{ min: 3, max: 5 }} />
    <CommitCleanupProbe context={context} synth={synth} /></>;
}

const unison = { frequency: createFrequencyRange(0), range: "8", enabled: true } as const;
const midiInput: MidiInput = { onmidimessage: null, id: "input", name: "Test input", type: "input", state: "connected" };
const secondInput: MidiInput = { ...midiInput, id: "input:2", name: "Second test input" };
const midiAccess = { inputs: new Map([midiInput, secondInput].map(input => [input.id, input])),
  onstatechange: null as ((event: { port: Pick<MidiInput, "id" | "name" | "state"> & { type: "input" | "output" } }) => void) | null };
beforeEach(() => {
  commitCleanup = null; committedBridge = null; acceptanceTrace = null;
  vi.useFakeTimers();
  vi.stubGlobal("AudioWorkletNode", Worklet);
  for (const input of [midiInput, secondInput]) Object.assign(input, { onmidimessage: null, state: "connected" });
  midiAccess.onstatechange = null;
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(midiAccess);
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
const pitchOf = (midi: number) => A4 * 2 ** ((midi - 69) / 12);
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
  const send = (status: number, note: number, velocity = 100, input = midiInput) => input.onmidimessage!({ data: new Uint8Array([status, note, velocity]) });
  const connect = (input: MidiInput, state: MidiInput["state"]) => { input.state = state; midiAccess.onstatechange!({ port: input }); };
  const newFilter = (owner = audio) => new AudioWorkletNode(owner.context, "filter");
  return {
    audio, onCommit, latest, show, newFilter, unmount: view.unmount,
    on: (note: number, input = midiInput) => act(() => send(0x90, note, 100, input)),
    off: (note: number, input = midiInput) => act(() => send(0x80, note, 0, input)),
    unplug: (input = midiInput) => act(() => connect(input, "disconnected")),
    plug: (input = midiInput) => act(() => connect(input, "connected")),
    send, connect,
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

  it("maintains the replayed note behind fixed-pitch OSC3 and rejoins without retriggering", async () => {
    const rig = await start();
    act(() => useSynthStore.setState({ osc3Control: false }));
    rig.on(67); const filter = rig.ready(); rig.advance(100);
    const osc3 = rig.audio.oscillators[2];
    const mixerGain = [...rig.audio.edges.get(osc3)!][0] as GainNode;
    const level = () => rig.audio.param(mixerGain.gain).at(rig.audio.context.currentTime);
    expect(level()).toBeGreaterThan(0);
    expect(rig.audio.effectivePitch(osc3)).toBe(440);
    const writes = rig.audio.oscillators.map(node => rig.audio.param(node.frequency).calls.length);
    act(() => useSynthStore.setState({ osc3Control: true })); rig.advance(20);
    expect(level()).toBeGreaterThan(0);
    expect(rig.audio.effectivePitch(osc3)).toBeCloseTo(pitchOf(67), 9);
    expect(rig.audio.oscillators.slice(0, 2).map(node => rig.audio.param(node.frequency).calls.length)).toEqual(writes.slice(0, 2));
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

// Acts after the commit that adds the core nodes, or, for a replacement, after
// the earlier commit that swaps the context. Passive effects have not run yet.
function during(rig: Rig, action: () => void, commitStage: "core nodes" | "replacement context" = "core nodes") {
  let done = false;
  rig.onCommit.current = commit => {
    rig.latest.current = commit;
    if (done || (commit.vca !== null) !== (commitStage === "core nodes")) return;
    done = true; action();
  };
  return () => done;
}

describe("input between a graph commit and its activation", () => {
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

  it.each(["pointer", "midi"] as const)("keeps a %s note accepted while the replacement commits", async source => {
    const rig = await start();
    rig.on(67); rig.ready(); rig.advance(100);
    const next = recordingAudioContext(), filter = rig.newFilter(next);
    const ran = during(rig, () => {
      if (source === "pointer") screen.getByTestId("key-E4").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      else rig.send(0x90, 64);
    }, "replacement context");
    rig.show({ audio: next, filter });
    expect(ran()).toBe(true);
    // The retired G4 is gone, and the accepted E4 sounds exactly once.
    expect(cutoffs(filter)).toEqual([trackedCutoff(64)]); expect(rig.loudnessAttacks(next)).toBe(1);
    expectSounding(rig, 64, "E4", next);
    expect(rig.audio.running.size).toBe(0);
    if (source === "pointer") pointer(false); else rig.off(64);
    expect(releases(filter)).toBe(1); expectSilent(rig, next); rig.off(67);
  });

  it("does not replay a note released while the replacement commits", async () => {
    const rig = await start();
    rig.ready(); pointer(true); rig.advance(100);
    const next = recordingAudioContext(), filter = rig.newFilter(next);
    const ran = during(rig, () => screen.getByTestId("key-E4").dispatchEvent(new MouseEvent("pointerup", { bubbles: true })), "replacement context");
    rig.show({ audio: next, filter }); rig.advance(300, next);
    expect(ran()).toBe(true); expect(cutoffs(filter)).toEqual([]); expect(rig.loudnessAttacks(next)).toBe(0);
    expect(rig.gate(next)).toBe(0);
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

describe("MIDI input disconnection", () => {
  it("never sounds notes whose input disconnected before readiness", async () => {
    const rig = await start();
    rig.on(60); rig.on(67); rig.unplug();
    const filter = rig.ready(); rig.advance(300);
    expect(messages(filter)).toEqual([]); expect(rig.loudnessAttacks()).toBe(0); expectSilent(rig);
  });

  it("replays the note still held on another input", async () => {
    const rig = await start();
    rig.on(60); rig.on(64, secondInput); rig.on(67); rig.unplug();
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(64)]); expect(rig.loudnessAttacks()).toBe(1);
    expectSounding(rig, 64, "E4");
    rig.off(64, secondInput); expect(cutoffs(filter)).toHaveLength(1); expectSilent(rig);
  });

  it("drops the note when its input disconnects between commit and activation", async () => {
    const rig = await start();
    rig.on(67);
    const ran = during(rig, () => rig.connect(midiInput, "disconnected"));
    rig.show({ audio: rig.audio });
    const filter = rig.newFilter(); rig.show({ filter }); rig.advance(300);
    expect(ran()).toBe(true); expect(messages(filter)).toEqual([]);
    expect(rig.loudnessAttacks()).toBe(0); expectSilent(rig);
  });

  it.each([false, true])("does not send a disconnected note to a filter that is still loading (modulation %s)", async modulation => {
    const rig = await start();
    act(() => useSynthStore.setState({ filterModulationOn: modulation }));
    rig.on(64, secondInput); rig.on(67); rig.show({ audio: rig.audio });
    expectSounding(rig, 67, "G4");
    rig.unplug(); expectSounding(rig, 64, "E4");
    const filter = rig.newFilter(); rig.show({ filter }); rig.advance(300);
    expect(cutoffs(filter)).toEqual([trackedCutoff(64)]);
    rig.unplug(secondInput); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("releases an immediate modulation-mode attack on disconnect without late replay", async () => {
    const rig = await start();
    act(() => useSynthStore.setState({ filterModulationOn: true }));
    const filter = rig.ready(); rig.on(67);
    expect(cutoffs(filter)).toEqual([trackedCutoff(67)]);
    rig.unplug(); rig.advance(500);
    expect(cutoffs(filter)).toEqual([trackedCutoff(67)]); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("hands back once, never through another note of the same input", async () => {
    const rig = await start(); const filter = rig.ready();
    pointer(true); rig.on(60); rig.on(67); rig.unplug();
    expect(cutoffs(filter)).toEqual([64, 60, 67, 64].map(trackedCutoff)); expect(releases(filter)).toBe(0);
    expect(rig.loudnessAttacks()).toBe(4);
    expectSounding(rig, 64, "E4");
    pointer(false); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("falls silent when no other note is held", async () => {
    const rig = await start(); const filter = rig.ready();
    rig.on(60); rig.on(67); expectSounding(rig, 67, "G4"); rig.unplug();
    expect(cutoffs(filter)).toHaveLength(2); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("leaves the active note alone when an inactive input disconnects", async () => {
    const rig = await start(); const filter = rig.ready();
    rig.on(60); rig.on(67, secondInput); expectSounding(rig, 67, "G4");
    const gate = rig.audio.param(rig.latest.current!.vca!.gain).calls.length, sent = messages(filter).length;
    rig.unplug(); expectSounding(rig, 67, "G4");
    expect(messages(filter)).toHaveLength(sent);
    expect(rig.audio.param(rig.latest.current!.vca!.gain).calls).toHaveLength(gate);
    rig.off(67, secondInput); // C4 must not come back.
    expect(cutoffs(filter)).toHaveLength(2); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("keeps a pitch that another input also holds", async () => {
    const rig = await start(); const filter = rig.ready();
    rig.on(67); rig.on(67, secondInput); rig.unplug(); expectSounding(rig, 67, "G4");
    expect(releases(filter)).toBe(0);
    rig.off(67, secondInput); expect(releases(filter)).toBe(1); expectSilent(rig);
  });

  it("plays the same key again after reconnecting", async () => {
    const rig = await start(); const filter = rig.ready();
    rig.on(67); rig.unplug(); rig.plug(); rig.on(67);
    expect(cutoffs(filter)).toEqual([67, 67].map(trackedCutoff)); expectSounding(rig, 67, "G4");
    rig.off(67); expectSilent(rig);
  });

  it("tracks an input first connected after the page loaded", async () => {
    const rig = await start();
    const late: MidiInput = { ...midiInput, id: "late", onmidimessage: null };
    rig.plug(late); rig.on(64, late); rig.on(60); rig.on(67, late); rig.unplug(late);
    const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([trackedCutoff(60)]); expectSounding(rig, 60, "C4");
    rig.off(60); expectSilent(rig);
  });
});

describe("lifecycle corrections",()=>{
 it("retains replacement ownership accepted during a descendant layout cleanup",async()=>{
  const rig=await start();rig.ready();rig.advance(100);let fired=false;
  const listener=()=>committedBridge?.noteOn?.("E4","midi:sync-bridge");
  window.addEventListener("review-midi",listener);
  commitCleanup=()=>{if(fired)return;fired=true;window.dispatchEvent(new Event("review-midi"));};
  const next=recordingAudioContext(),filter=rig.newFilter(next);acceptanceTrace=[];
  rig.show({audio:next,filter});commitCleanup=null;window.removeEventListener("review-midi",listener);
  expect(acceptanceTrace).toEqual([{ context: next.context, note: "E4", result: "E4" }]); acceptanceTrace=null;
  expect(fired).toBe(true);expect(cutoffs(filter)).toEqual([trackedCutoff(64)]);expectSounding(rig,64,"E4",next);
 });
 it("attaches a replacement MIDIInput object when reconnecting with the same id",async()=>{
  const rig=await start();rig.ready();rig.on(67);rig.unplug();
  const replacement: MidiInput={...midiInput,state:"connected",onmidimessage:null};
  rig.plug(replacement);expect(replacement.onmidimessage).not.toBeNull();
  rig.on(64,replacement);expectSounding(rig,64,"E4");rig.off(64,replacement);expectSilent(rig);
 });
 it("ignores an old input handler after disconnect",async()=>{
  const rig=await start();const filter=rig.ready();const old=midiInput.onmidimessage!;rig.unplug();
  act(()=>old({data:new Uint8Array([0x90,67,100])}));rig.advance(100);
  expect(cutoffs(filter)).toEqual([]);expect(rig.gate()).toBe(0);
 });
 it("does not let a retained disconnect subscription mutate global state after unmount",async()=>{
  const rig=await start();rig.on(67);rig.ready();const old=midiAccess.onstatechange!;rig.unmount();
  act(()=>useSynthStore.setState({activeKeys:"C5"}));
  act(()=>old({port:{...midiInput,state:"disconnected"}}));expect(activeNote()).toBe("C5");
 });
 it("makes repeated disconnect notifications idempotent",async()=>{
  const rig=await start();const filter=rig.ready();pointer(true);rig.on(60);rig.on(67);rig.unplug();
  const attacks=cutoffs(filter),count=releases(filter);rig.unplug();rig.unplug();
  expect(cutoffs(filter)).toEqual(attacks);expect(releases(filter)).toBe(count);expectSounding(rig,64,"E4");
 });
});

it("second-device same-pitch press retriggers once and owners release independently",async()=>{
 const rig=await start();const filter=rig.ready();rig.on(67);rig.on(67,secondInput);
 expect(cutoffs(filter)).toHaveLength(2);expect(rig.loudnessAttacks()).toBe(2);
 rig.on(67,secondInput);expect(cutoffs(filter)).toHaveLength(2);
 rig.off(67);expect(releases(filter)).toBe(0);expectSounding(rig,67,"G4");
 rig.off(67,secondInput);expect(releases(filter)).toBe(1);expectSilent(rig);
});


it.each([false, true])("keeps successive generations isolated under synchronous commit input (StrictMode %s)", async strict => {
  const rig = await start(strict); rig.on(67); rig.ready(); rig.advance(100);
  const stale: SimpleSynthObject[] = [];
  for (const [midi, note] of [[64, "E4"], [69, "A4"], [72, "C5"]] as const) {
    stale.push(rig.latest.current!.synth);
    let once = false;
    const listener = () => committedBridge?.noteOn?.(note, "midi:commit");
    window.addEventListener("review-midi", listener);
    commitCleanup = () => { if (!once) { once = true; window.dispatchEvent(new Event("review-midi")); } };
    const next = recordingAudioContext(), filter = rig.newFilter(next);
    rig.show({ audio: next, filter }); commitCleanup = null;
    window.removeEventListener("review-midi", listener);
    expect(once).toBe(true); expect(cutoffs(filter)).toHaveLength(1);
    expect(cutoffs(filter)[0]).toBeCloseTo(trackedCutoff(midi), 10);
    expect(rig.loudnessAttacks(next)).toBe(1); expectSounding(rig, midi, note, next);
    const graph = [...next.graphEvents], attacks = rig.loudnessAttacks(next);
    for (const old of stale) {
      expect(old.noteOn?.("G4", "pointer")).toBeNull();
      expect(old.noteOff?.(note, "midi:commit")).toBeNull();
      old.triggerAttack("G4"); old.triggerRelease();
    }
    expect(next.graphEvents).toEqual(graph); expect(rig.loudnessAttacks(next)).toBe(attacks);
    act(() => rig.latest.current!.synth.noteOff?.(note, "midi:commit"));
    expectSilent(rig, next); expect(releases(filter)).toBe(1); // Never hands back to retired G4.
  }
  const current = rig.latest.current!.synth;
  rig.show({ audio: null, filter: null });
  expect(current.noteOn?.("G4", "pointer")).toBeNull();
  rig.on(60); const next = recordingAudioContext(), filter = rig.newFilter(next);
  rig.show({ audio: next, filter }); expect(cutoffs(filter)).toEqual([trackedCutoff(60)]);
  expectSounding(rig, 60, "C4", next); rig.off(60); expectSilent(rig, next);
  const last = rig.latest.current!.synth; rig.unmount();
  expect(last.noteOn?.("G4", "pointer")).toBeNull();
});


it("retires a closed context and preserves only newly pending notes on reinitialization", async () => {
  const rig = await start(true); rig.on(67); rig.ready(); rig.advance(100);
  const stale = rig.latest.current!.synth;
  // The shared node mock's close() is a spy; publish the native closed state
  // explicitly so this fixture exercises the context-state guard.
  vi.mocked(rig.audio.context.close).mockImplementationOnce(async () => {
    Object.defineProperty(rig.audio.context, "state", { value: "closed", configurable: true });
  });
  await act(async () => { await rig.audio.context.close(); });
  expect(stale.noteOn?.("C5", "midi:closed")).toBeNull();
  rig.show({ audio: null, filter: null }); rig.on(60);
  const next = recordingAudioContext(), filter = rig.newFilter(next); rig.show({ audio: next, filter });
  expect(cutoffs(filter)).toEqual([trackedCutoff(60)]); expectSounding(rig, 60, "C4", next);
  rig.off(60); expectSilent(rig, next); rig.unmount();
  expect(stale.noteOn?.("C5", "pointer")).toBeNull();
});

it.each([false, true])("clears published ownership when a real context is replaced (StrictMode %s)", async strict => {
  const rig = await start(strict); rig.on(67); rig.ready(); expectSounding(rig, 67, "G4");
  const next = recordingAudioContext(), filter = rig.newFilter(next);
  rig.show({ audio: next, filter });
  expect(activeNote(), "retired context must not remain published").toBeNull();
  expect(cutoffs(filter)).toEqual([]); expectSilent(rig, next);
});

it("clears published ownership on the context's closed event", async () => {
  const rig = await start(true); rig.on(67); rig.ready(); expectSounding(rig, 67, "G4");
  act(() => {
    Object.defineProperty(rig.audio.context, "state", { value: "closed", configurable: true });
    rig.audio.context.dispatchEvent(new Event("statechange"));
  });
  expect(activeNote(), "closed context must not remain published").toBeNull();
  expect(rig.latest.current!.synth.noteOn?.("C5", "pointer")).toBeNull();
});

it.each([false, true])("clears published ownership on unmount (audio ready %s)", async ready => {
  const rig = await start(true); rig.on(67); if (ready) rig.ready();
  expect(activeNote()).toBe("G4"); rig.unmount();
  expect(activeNote(), "unmounted ownership must not remain published").toBeNull();
});

it.each(["G4", "C5"])("old cleanup preserves a successor instrument's %s publication", async note => {
  const old = await start(); old.on(67); old.ready(); expectSounding(old, 67, "G4");
  const successor = await start(); successor.ready();
  act(() => successor.latest.current!.synth.noteOn?.(note, "pointer"));
  expect(activeNote()).toBe(note);
  old.unmount();
  expect(activeNote(), "old cleanup cannot clear a successor, even at the same pitch").toBe(note);
  expectSounding(successor, note === "G4" ? 67 : 72, note);
  successor.unmount(); expect(activeNote()).toBeNull();
});

it("old closure and cleanup cannot clear E4 accepted inside the replacement commit", async () => {
  const rig = await start(); rig.on(67); rig.ready(); expectSounding(rig, 67, "G4");
  let once = false;
  const publications: (Note | null)[] = [];
  const unsubscribe = useSynthStore.subscribe(state => { publications.push(state.activeKeys); });
  const listener = () => {
    committedBridge?.noteOn?.("E4", "midi:commit");
    Object.defineProperty(rig.audio.context, "state", { value: "closed", configurable: true });
    rig.audio.context.dispatchEvent(new Event("statechange"));
  };
  window.addEventListener("review-midi", listener);
  commitCleanup = () => { if (!once) { once = true; window.dispatchEvent(new Event("review-midi")); } };
  const next = recordingAudioContext(), filter = rig.newFilter(next);
  rig.show({ audio: next, filter }); commitCleanup = null; window.removeEventListener("review-midi", listener);
  unsubscribe();
  expect(once).toBe(true);
  expect(publications).toContain("E4");
  expect(publications.slice(publications.indexOf("E4")), "retired closure/cleanup cannot transiently clear a successor").not.toContain(null);
  expectSounding(rig, 64, "E4", next);
  expect(cutoffs(filter)).toEqual([trackedCutoff(64)]); expect(rig.loudnessAttacks(next)).toBe(1);
});

it("rejects ownership reclaim immediately after the replacement accepts E4", async () => {
  const rig = await start(); rig.on(67); const oldFilter = rig.ready(); expectSounding(rig, 67, "G4");
  const retired = rig.latest.current!.synth, retiredGain = rig.latest.current!.vca!;
  let oldGainBefore = 0, oldGainAfter = 0;
  let accepted: string | null | undefined, reclaimed: string | null | undefined;
  let publication: Note | null = null, oldAttackCount = 0, oldAttacksAfter = 0, once = false;
  const listener = () => {
    accepted = committedBridge?.noteOn?.("E4", "midi:commit");
    oldAttackCount = cutoffs(oldFilter).length;
    oldGainBefore = rig.audio.param(retiredGain.gain).calls.length;
    reclaimed = retired.noteOn?.("G4", "midi:retired"); // Before passive cleanup retires the old graph.
    publication = activeNote(); oldAttacksAfter = cutoffs(oldFilter).length;
    oldGainAfter = rig.audio.param(retiredGain.gain).calls.length;
  };
  window.addEventListener("review-midi", listener);
  commitCleanup = () => { if (!once) { once = true; window.dispatchEvent(new Event("review-midi")); } };
  const next = recordingAudioContext(), filter = rig.newFilter(next);
  rig.show({ audio: next, filter }); commitCleanup = null; window.removeEventListener("review-midi", listener);
  expect(once).toBe(true); expect(accepted).toBe("E4");
  expect(reclaimed, "retired generation cannot reclaim immediately after E4 acceptance").toBeNull();
  expect(publication, "reclaim cannot replace E4 publication").toBe("E4");
  expect(oldAttacksAfter).toBe(oldAttackCount);
  expect(oldGainAfter, "reclaim cannot schedule a loudness attack").toBe(oldGainBefore);
  expect(cutoffs(filter)).toEqual([trackedCutoff(64)]); expect(rig.loudnessAttacks(next)).toBe(1);
  expectSounding(rig, 64, "E4", next);
});


it("restores pending publication through root StrictMode effect replay", async () => {
  let once = false;
  commitCleanup = () => {
    if (once) return; once = true;
    committedBridge?.noteOn?.("G4", "pointer");
  };
  const rig = await start(true); commitCleanup = null;
  expect(once).toBe(true); expect(activeNote()).toBe("G4");
  const filter = rig.ready(); expectSounding(rig, 67, "G4");
  expect(cutoffs(filter)).toEqual([trackedCutoff(67)]); expect(rig.loudnessAttacks()).toBe(1);
  act(() => rig.latest.current!.synth.noteOff?.("G4", "pointer")); expectSilent(rig);
});

it("starts a remounted instrument without retired publication or ownership", async () => {
  const old = await start(); old.on(67); old.ready(); expectSounding(old, 67, "G4");
  old.unmount(); expect(activeNote()).toBeNull();
  const current = await start(); const filter = current.ready(); expect(activeNote()).toBeNull();
  expect(cutoffs(filter)).toEqual([]);
  current.on(67); expectSounding(current, 67, "G4");
  current.off(67); expectSilent(current); current.unmount(); expect(activeNote()).toBeNull();
});

it("retired keyboard cleanup cannot clear a same-pitch successor publication", async () => {
  const old = await start(); old.ready(); pointer(true, "G4"); expectSounding(old, 67, "G4");
  const successor = await start(); successor.ready();
  act(() => successor.latest.current!.synth.noteOn?.("G4", "midi:successor"));
  old.unmount();
  expect(activeNote(), "retired keyboard cleanup cannot publish over the successor").toBe("G4");
  expectSounding(successor, 67, "G4"); successor.unmount();
});

// MIDI channel numbers here are the wire's zero-based status nibble.
const channelNote = (rig: Rig, down: boolean, note: number, channel = 0, input = midiInput) =>
  act(() => rig.send((down ? 0x90 : 0x80) | channel, note, down ? 100 : 0, input));
const panic = (rig: Rig, cc: number, channel = 0, input = midiInput) =>
  act(() => rig.send(0xb0 | channel, cc, 0, input));

describe("channel-scoped MIDI panic", () => {
  it.each([120, 123])("CC%s removes all and only its pending channel before readiness", async cc => {
    const rig = await start();
    channelNote(rig, true, 64, 1); channelNote(rig, true, 67); channelNote(rig, true, 72);
    panic(rig, cc); panic(rig, cc);
    expect(activeNote(), "pending panic handback").toBe("E4");
    const filter = rig.ready(); expect(cutoffs(filter)).toEqual([trackedCutoff(64)]);
    expectSounding(rig, 64, "E4");
    channelNote(rig, false, 64, 1); expectSilent(rig);
    channelNote(rig, true, 67); expectSounding(rig, 67, "G4");
  });
  it.each([120, 123])("CC%s removes the last pending note and prevents replay", async cc => {
    const rig = await start(); rig.on(67); panic(rig, cc);
    expect(activeNote()).toBeNull(); const filter = rig.ready();
    expect(cutoffs(filter)).toEqual([]); expect(rig.loudnessAttacks()).toBe(0); expectSilent(rig);
  });
  it.each([120, 123])("CC%s works during graph commit before activation", async cc => {
    const rig = await start(); rig.on(67);
    const ran = during(rig, () => rig.send(0xb0, cc, 0));
    const filter = rig.ready(); expect(ran()).toBe(true);
    expect(activeNote()).toBeNull(); expect(cutoffs(filter)).toEqual([]); expectSilent(rig);
  });
  it.each([120, 123])("CC%s has distinct envelope behavior and repeat is inert", async cc => {
    const rig = await start(); const filter = rig.ready(); rig.on(67); expectSounding(rig, 67, "G4");
    panic(rig, cc); expect(activeNote(), "panic publication").toBeNull();
    expect(releases(filter)).toBe(1);
    if (cc === 120) expect(rig.gate(), "CC120 bypasses release").toBe(0);
    else expect(rig.gate(), "CC123 preserves release").toBeGreaterThan(0);
    const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
    panic(rig, cc); expect(releases(filter)).toBe(1);
    expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
    expectSilent(rig); rig.on(72); expectSounding(rig, 72, "C5");
  });
  it.each([120, 123])("CC%s cannot release the same pitch on another channel or device", async cc => {
    const rig = await start(); const filter = rig.ready();
    channelNote(rig, true, 67, 0, secondInput); channelNote(rig, true, 67, 15); channelNote(rig, true, 67);
    expect(cutoffs(filter)).toHaveLength(3);
    panic(rig, cc); expectSounding(rig, 67, "G4"); expect(cutoffs(filter)).toHaveLength(4);
    channelNote(rig, false, 67, 15); expectSounding(rig, 67, "G4");
    channelNote(rig, false, 67, 0, secondInput); expectSilent(rig);
  });
  it.each([120, 123])("CC%s removes multiple active-channel notes with one handback", async cc => {
    const rig = await start(); const filter = rig.ready(); rig.on(64, secondInput); rig.on(67); rig.on(72);
    const count = cutoffs(filter).length;
    panic(rig, cc); expect(cutoffs(filter)).toHaveLength(count + 1); expectSounding(rig, 64, "E4");
    rig.off(64, secondInput); expectSilent(rig);
  });
  it.each([120, 123])("CC%s leaves inactive owners and cross-source priority intact", async cc => {
    const rig = await start(); const filter = rig.ready(); rig.on(67); pointer(true); qwerty(true);
    expect(activeNote()).toBe("G4");
    const count = cutoffs(filter).length; const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
    panic(rig, cc); expect(cutoffs(filter)).toHaveLength(count);
    expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
    qwerty(false); expectSounding(rig, 64, "E4"); pointer(false); expectSilent(rig);
  });
  it("CC120 cuts its already released tail; CC123 does not", async () => {
    const rig = await start(); rig.ready(); rig.on(67); expectSounding(rig, 67, "G4"); rig.off(67);
    rig.advance(1); expect(rig.gate(), "tail must be sounding").toBeGreaterThan(0);
    panic(rig, 123); expect(rig.gate()).toBeGreaterThan(0);
    panic(rig, 120); expect(rig.gate(), "released MIDI tail must be cut").toBe(0); expect(activeNote()).toBeNull();
  });
  it.each(["device", "channel", "pointer", "keyboard"] as const)("CC120 cannot cut an unrelated %s release tail", async source => {
    const rig = await start(); rig.ready();
    rig.on(72); expectSounding(rig, 72, "C5"); rig.off(72);
    if (source === "device") { rig.on(67, secondInput); rig.advance(100); rig.off(67, secondInput); }
    if (source === "channel") { channelNote(rig, true, 67, 1); rig.advance(100); channelNote(rig, false, 67, 1); }
    if (source === "pointer") { pointer(true); rig.advance(100); pointer(false); }
    if (source === "keyboard") { qwerty(true); rig.advance(100); qwerty(false); }
    rig.advance(1); const before = rig.gate(); expect(before).toBeGreaterThan(0);
    const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
    panic(rig, 120); expect(rig.gate()).toBe(before);
    expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
  });
  it.each([["different pitches", 60, "C4"], ["the same pitch", 67, "G4"]] as const)(
    "after handback between channels on %s, CC120 cuts only the last sounded owner's tail", async (_, survivor, name) => {
      const rig = await start(); rig.ready();
      channelNote(rig, true, survivor, 1); channelNote(rig, true, 67); expectSounding(rig, 67, "G4");
      channelNote(rig, false, 67); expectSounding(rig, survivor, name);
      channelNote(rig, false, survivor, 1); rig.advance(1);
      const before = rig.gate(); expect(before, "tail must be sounding").toBeGreaterThan(0);
      panic(rig, 120); expect(rig.gate(), "earlier owner cannot cut the tail").toBe(before);
      panic(rig, 120, 1); expect(rig.gate(), "last sounded owner cuts the tail").toBe(0);
    }
  );
  it("disconnect of the last owner keeps the normal release envelope", async () => {
    const rig = await start(); const filter = rig.ready(); rig.on(67); expectSounding(rig, 67, "G4");
    const held = rig.gate(); rig.unplug();
    expect(activeNote()).toBeNull(); expect(releases(filter)).toBe(1);
    expect(rig.gate(), "disconnect must not cut immediately").toBe(held);
    rig.advance(1); expect(rig.gate()).toBeGreaterThan(0); expect(rig.gate()).toBeLessThan(held);
    expectSilent(rig);
  });
  it("disconnect retires all channels once; retained panic and note callbacks are inert", async () => {
    const rig = await start(); const filter = rig.ready(); rig.on(64, secondInput);
    channelNote(rig, true, 67, 0); channelNote(rig, true, 72, 15);
    const stale = midiInput.onmidimessage!; const count = cutoffs(filter).length;
    rig.unplug(); expectSounding(rig, 64, "E4"); expect(cutoffs(filter)).toHaveLength(count + 1);
    const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
    act(() => { stale({ data: new Uint8Array([0xb0, 120, 0]) }); stale({ data: new Uint8Array([0xbf, 123, 0]) }); });
    expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls); expect(activeNote()).toBe("E4");
    rig.plug(); channelNote(rig, true, 72, 15); expectSounding(rig, 72, "C5");
  });
  it.each([120, 123])("CC%s cancels attacks queued for filter initialization", async cc => {
    const rig = await start(); rig.show({ audio: rig.audio, filter: null }); rig.on(67); panic(rig, cc);
    const filter = rig.newFilter(); rig.show({ filter }); rig.advance(300);
    expect(cutoffs(filter)).toEqual([]); expectSilent(rig);
  });
  it("notes, channel panics and disconnects allocate no graph resources over 100 notes", async () => {
    const rig = await start(); rig.ready();
    const events = rig.audio.graphEvents.length; const connections = rig.audio.connections.size;
    for (let i = 0; i < 100; i++) { channelNote(rig, true, 60 + i % 12, i % 16); panic(rig, i % 2 ? 120 : 123, i % 16); }
    expect(rig.audio.oscillators).toHaveLength(3); expect(rig.audio.controlSources).toHaveLength(3);
    expect(rig.audio.graphEvents).toHaveLength(events); expect(rig.audio.connections.size).toBe(connections); expectSilent(rig);
  });
});

it.each(([120, 123] as const).flatMap(cc => (["pointer", "keyboard"] as const).map(source => [cc, source] as const)))(
  "CC%s hands active MIDI back to unaffected %s", async (cc, source) => {
    const rig = await start(); const filter = rig.ready();
    if (source === "pointer") pointer(true); else qwerty(true);
    rig.on(72); expectSounding(rig, 72, "C5"); const count = cutoffs(filter).length;
    panic(rig, cc); expect(cutoffs(filter)).toHaveLength(count + 1);
    expectSounding(rig, source === "pointer" ? 64 : 67, source === "pointer" ? "E4" : "G4");
    if (source === "pointer") pointer(false); else qwerty(false); expectSilent(rig);
  }
);
it("a retired registration's panic cannot silence same-device ownership after reconnect", async () => {
  const rig = await start(); rig.ready(); rig.on(67); const stale = midiInput.onmidimessage!;
  rig.unplug(); rig.plug(); rig.on(72); expectSounding(rig, 72, "C5");
  const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
  act(() => { stale({ data: new Uint8Array([0xb0, 120, 0]) }); stale({ data: new Uint8Array([0xb0, 123, 0]) }); });
  expect(activeNote()).toBe("C5"); expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
  panic(rig, 120); expect(rig.gate()).toBe(0); expect(activeNote()).toBeNull();
});
it("a retained panic operation cannot clear a replacement generation", async () => {
  const rig = await start(); rig.ready(); rig.on(67); const old = rig.latest.current!.synth;
  const replacement = recordingAudioContext(); rig.show({ audio: replacement, filter: rig.newFilter(replacement) });
  rig.off(67); rig.on(72); expectSounding(rig, 72, "C5", replacement);
  const calls = replacement.param(rig.latest.current!.vca!.gain).calls.length;
  act(() => old.releaseSources?.(['midi:["input",0]'], true));
  expect(activeNote()).toBe("C5"); expect(replacement.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
});
it("retained panic callbacks after unmount cannot affect a remounted instrument", async () => {
  const old = await start(); old.ready(); old.on(67); const stale = midiInput.onmidimessage!; old.unmount();
  const rig = await start(); rig.ready(); rig.on(67); expectSounding(rig, 67, "G4");
  const calls = rig.audio.param(rig.latest.current!.vca!.gain).calls.length;
  act(() => { stale({ data: new Uint8Array([0xb0, 120, 0]) }); stale({ data: new Uint8Array([0xb0, 123, 0]) }); });
  expect(activeNote()).toBe("G4"); expect(rig.audio.param(rig.latest.current!.vca!.gain).calls.length).toBe(calls);
  panic(rig, 120); expect(rig.gate()).toBe(0);
});

// Admission follows explicit intent synchronously, not React readiness or the
// browser's AudioContext state. The existing ownership gate stays authoritative.
describe("explicit powered-off MIDI admission", () => {
  it.each([false, true])("ignores new/repeated off-time notes without replay (pending graph %s)", async pending => {
    const rig = await start();
    if (pending) {
      let checked = false;
      rig.onCommit.current = commit => {
        rig.latest.current = commit;
        if (!checked && commit.vca === null) {
          checked = true;
          notifyInstrumentPowerOff(rig.audio.context);
          rig.send(0x90,60); // Native delivery before graph passive readiness.
        }
      };
      rig.show({ audio: rig.audio }); expect(checked).toBe(true);
    } else rig.ready();
    act(() => notifyInstrumentPowerOff(rig.audio.context));
    rig.on(60); rig.on(60); rig.on(72, secondInput);
    expect(activeNote()).toBeNull();
    act(() => notifyInstrumentPowerOn(rig.audio.context));
    const filter = rig.ready(); rig.advance(300);
    expect(cutoffs(filter)).toEqual([]); expectSilent(rig);
    rig.on(60); expectSounding(rig,60,"C4"); rig.off(60); expectSilent(rig);
  });
  it("preserves an existing held owner despite off-time repeats and overlapping sources", async () => {
    const rig=await start(); const filter=rig.ready(); rig.on(67); rig.advance(100);
    act(()=>notifyInstrumentPowerOff(rig.audio.context));
    rig.on(67); rig.on(72,secondInput);
    expect(activeNote()).toBe("G4"); expect(cutoffs(filter)).toHaveLength(1);
    act(()=>notifyInstrumentPowerOn(rig.audio.context));
    rig.off(67); expectSilent(rig); rig.off(72,secondInput); expectSilent(rig);
  });
  it.each(["off", "zero", "120", "123", "disconnect"])("processes %s while off without leaving stale device/channel ownership", async action => {
    const rig=await start(); rig.ready(); rig.on(60); rig.on(67,secondInput);
    act(()=>notifyInstrumentPowerOff(rig.audio.context));
    if(action==="off")rig.off(67,secondInput);
    else if(action==="disconnect")rig.unplug(secondInput);
    else act(()=>rig.send(action==="zero"?0x90:0xb0,action==="zero"?67:Number(action),0,secondInput));
    expect(activeNote()).toBe("C4");
    act(()=>notifyInstrumentPowerOn(rig.audio.context));
    rig.off(60); expectSilent(rig);
  });
  it("keeps cleanup channel-scoped while rejecting new off-time owners", async () => {
    const rig=await start(); rig.ready();
    act(()=>{rig.send(0x90,60);rig.send(0x91,67);notifyInstrumentPowerOff(rig.audio.context);rig.send(0x92,72);rig.send(0xb1,123,0);});
    expect(activeNote()).toBe("C4");
    act(()=>{notifyInstrumentPowerOn(rig.audio.context);rig.send(0xb0,120,0);}); expectSilent(rig);
  });
  it("accepts browser-suspended notes and resumes admission at power-on intent before publication", async () => {
    const rig=await start(); rig.ready();
    vi.spyOn(rig.audio.context,"suspend").mockImplementation(async()=>{
      Object.defineProperty(rig.audio.context,"state",{configurable:true,value:"suspended"});
      rig.audio.context.dispatchEvent(new Event("statechange"));
    });
    vi.spyOn(rig.audio.context,"resume").mockImplementation(async()=>{
      Object.defineProperty(rig.audio.context,"state",{configurable:true,value:"running"});
      rig.audio.context.dispatchEvent(new Event("statechange"));
    });
    await act(async()=>{await rig.audio.context.suspend();});
    expect(rig.audio.context.state).toBe("suspended");
    const paused=rig.audio.context.currentTime;rig.advance(20);expect(rig.audio.context.currentTime).toBe(paused);
    rig.on(60); expect(activeNote()).toBe("C4");
    act(()=>{notifyInstrumentPowerOff(rig.audio.context);rig.on(72);notifyInstrumentPowerOn(rig.audio.context);});
    rig.on(67); expect(activeNote()).toBe("G4");
    await act(async()=>{await rig.audio.context.resume();});expect(rig.audio.context.state).toBe("running");rig.off(67); expectSounding(rig,60,"C4");rig.off(60);expectSilent(rig);
  });
});

it('viewport retirement empties all input owners so late releases cannot hand back old notes', async()=>{
 const rig=await start();rig.on(60);rig.ready();
 act(()=>{rig.latest.current!.synth.noteOn?.('G4','keyboard');rig.latest.current!.synth.noteOn?.('C5','pointer');});
 expect(activeNote()).toBe('C5');
 act(()=>rig.latest.current!.synth.releaseAllNotes?.());expect(activeNote()).toBeNull();
 rig.off(60);expect(activeNote()).toBeNull();act(()=>{expect(rig.latest.current!.synth.noteOff?.('C5','pointer')).toBeNull();});
 expect(activeNote()).toBeNull();
 act(()=>{expect(rig.latest.current!.synth.noteOff?.('G4','keyboard')).toBeNull();});
 expectSilent(rig);
});

it.each([1, 2, 3])("two-pointer review sequence %i preserves the remaining owner's voice pitch and gate", async sequence => {
  const rig = await start(); rig.ready();
  const c = screen.getByTestId("key-C4"), d = screen.getByTestId("key-D4"), f = screen.getByTestId("key-F4");
  const previous = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  let hit: Element = c;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => hit });
  const move = (origin: Element, id: number, destination: Element) => { hit = destination; contact("pointermove", origin, id); };
  try {
    contact("pointerdown", c, 11);
    if (sequence === 2) {
      contact("pointerdown", f, 22); move(f, 22, c); move(f, 22, d); contact("pointerup", f, 22);
      expectSounding(rig, 60, "C4"); contact("pointerup", c, 11);
    } else {
      move(c, 11, d); const second = sequence === 1 ? c : d;
      contact("pointerdown", second, 22); contact("pointerup", c, 11);
      expectSounding(rig, sequence === 1 ? 60 : 62, sequence === 1 ? "C4" : "D4");
      contact("pointerup", second, 22);
    }
    expectSilent(rig);
  } finally {
    if (previous) Object.defineProperty(document, "elementFromPoint", previous);
    else Reflect.deleteProperty(document, "elementFromPoint");
  }
});

it.each(["pointerup", "pointercancel", "lostpointercapture"])("two contacts share a note until final %s, ignoring foreign and repeated pointer IDs", async ending => {
  const rig = await start(); rig.ready();
  const c = screen.getByTestId("key-C4"), d = screen.getByTestId("key-D4");
  contact("pointerdown", c, 11); contact("pointerdown", c, 22);
  contact(ending, c, 11); expectSounding(rig, 60, "C4");
  contact(ending, c, 11); expectSounding(rig, 60, "C4");
  contact(ending, c, 99); expectSounding(rig, 60, "C4");
  contact("pointerdown", d, 22); // Duplicate down cannot move or replace this contact.
  expectSounding(rig, 60, "C4");
  contact(ending, c, 22); expectSilent(rig);
});
it("two-pointer cancellation hands back through physical keyboard and MIDI ownership", async () => {
  const rig = await start(); rig.ready(); rig.on(67);
  fireEvent.keyDown(window, { key: "h", code: "KeyH" });
  const c = screen.getByTestId("key-C4");
  contact("pointerdown", c, 11); contact("pointerdown", c, 22);
  contact("pointercancel", c, 11); expectSounding(rig, 60, "C4");
  contact("lostpointercapture", c, 22); expectSounding(rig, 69, "A4");
  fireEvent.keyUp(window, { key: "h", code: "KeyH" }); expectSounding(rig, 67, "G4");
  rig.off(67); expectSilent(rig);
});
