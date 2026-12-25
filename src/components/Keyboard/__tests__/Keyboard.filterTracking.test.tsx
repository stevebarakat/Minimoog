import { useRef } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Keyboard } from "../Keyboard";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore, customRender } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { useEnvelopes } from "@/components/Minimoog/hooks/useEnvelopes";
import { useFilterEnvelope } from "@/components/Minimoog/hooks/useFilterEnvelope";
import { useMidiMessageHandler } from "../hooks/useMidiMessageHandler";
import { createFilterCutoffRange } from "@/store/types/synth";
import { calculateKeyboardControlledCutoff } from "@/utils/core";
import type { Note } from "@/types/note";

vi.unmock("@/store/synthStore");
class Worklet { port = { postMessage: vi.fn() }; }
let audio: ReturnType<typeof recordingAudioContext>, filter: AudioWorkletNode, gain: GainNode;
function Instrument() {
  const state = useSynthStore();
  const envelope = useFilterEnvelope({ audioContext: audio.context, filterNode: filter });
  const synth = useEnvelopes({ audioContext: audio.context, loudnessEnvelopeGain: gain,
    osc1: null, osc2: null, osc3: null, filterNode: filter, filterEnvelope: envelope });
  const synthRef = useRef(synth); synthRef.current = synth;
  const pressed = useRef(new Map<string, string>()), active = useRef<Note | null>(null);
  const midi = useMidiMessageHandler({ synthObjRef: synthRef, pressedKeysRef: pressed, activeKeysRef: active,
    setActiveKeysRef: { current: state.setActiveKeys }, pendingMod: useRef(null), pendingPitch: useRef(null) });
  return <>
    <button onClick={() => midi({ data: new Uint8Array([0x90, 67, 100]) })}>MIDI on</button>
    <button onClick={() => midi({ data: new Uint8Array([0x80, 67, 0]) })}>MIDI off</button>
    <Keyboard synth={synth} activeKeys={typeof state.activeKeys === "string" ? state.activeKeys : state.activeKeys?.note ?? null} onKeyDown={state.setActiveKeys}
      onKeyUp={() => {}} octaveRange={{ min: 3, max: 5 }} />
  </>;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("AudioWorkletNode", Worklet);
  audio = recordingAudioContext(); gain = audio.context.createGain(); gain.gain.value = 0;
  filter = new AudioWorkletNode(audio.context, "filter");
  useSynthStore.setState(createMockStore({ audioContext: { context: audio.context, isReady: true, error: null },
    keyboardControl1: true, keyboardControl2: true, filterCutoff: createFilterCutoffRange(-2), filterModulationOn: false,
    setActiveKeys: note => useSynthStore.setState(s => ({ activeKeys: typeof note === "function" ? note(s.activeKeys) : note })) }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const down = (key: string) => fireEvent.keyDown(window, { key, code: key === "g" ? "KeyG" : "KeyH" });
const up = (key: string) => fireEvent.keyUp(window, { key, code: key === "g" ? "KeyG" : "KeyH" });
const pointer = (note: string, on: boolean) => on ? fireEvent.pointerDown(screen.getByTestId(`key-${note}`)) : fireEvent.pointerUp(screen.getByTestId(`key-${note}`));
function expectNote(semitones: number, count: number) {
  const attacks = vi.mocked(filter.port.postMessage).mock.calls.flatMap(([message]) => message.envelopeAttack ? [message.envelopeAttack] : []);
  const offset = semitones / 12;
  expect(attacks).toHaveLength(count);
  expect(attacks[count - 1].startCutoff).toBeCloseTo(calculateKeyboardControlledCutoff(-2, offset * (1 + offset * .25)), 10);
}
it.each([false, true])("QWERTY first note, pointer overlap and handback (glide %s)", glideOn => {
  useSynthStore.setState({ glideOn }); customRender(<Instrument />, { withToast: true });
  down("g"); expectNote(7, 1); down("g"); expectNote(7, 1);
  pointer("C5", true); expectNote(12, 2); pointer("C5", false); expectNote(7, 3); up("g");
  down("g"); expectNote(7, 4); up("g");
  act(() => audio.advance(3000)); expect(audio.param(gain.gain).at(audio.context.currentTime)).toBe(0);
});
it.each([false, true])("pointer first note and QWERTY handback (glide %s)", glideOn => {
  useSynthStore.setState({ glideOn }); customRender(<Instrument />, { withToast: true });
  pointer("G4", true); expectNote(7, 1); down("h"); expectNote(9, 2); up("h"); expectNote(7, 3); pointer("G4", false);
});
it.each([false, true])("MIDI owner survives QWERTY Escape handback (glide %s)", glideOn => {
  useSynthStore.setState({ glideOn }); customRender(<Instrument />, { withToast: true });
  fireEvent.click(screen.getByText("MIDI on")); expectNote(7, 1); down("h"); expectNote(9, 2);
  fireEvent.keyDown(window, { key: "Escape", code: "Escape" }); expectNote(7, 3);
  expect(useSynthStore.getState().activeKeys).toBe("G4"); fireEvent.click(screen.getByText("MIDI off"));
});
