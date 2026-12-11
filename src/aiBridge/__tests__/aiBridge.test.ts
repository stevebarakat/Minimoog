import { describe, it, expect, vi, beforeEach } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { presets } from "@/data/presets";
import {
  PARAMS,
  noteToMidi,
  readParams,
  validateParam,
  type ParamValue,
} from "../protocol";
import { createNoteTracker, handleBridgeRequest } from "../useAiBridge";

vi.unmock("@/store/synthStore");

function otherValue(name: string): ParamValue {
  const spec = PARAMS[name];
  if (spec.kind === "number") return spec.min + 1;
  if (spec.kind === "boolean")
    return !readParams(useSynthStore.getState())[name];
  return spec.values[spec.values.length - 1];
}

function audioOn() {
  useSynthStore.setState({
    audioContext: { isReady: true, error: null, context: null },
  });
}

describe("AI bridge", () => {
  const midi = vi.fn();
  beforeEach(() => midi.mockClear());

  it("writes and reads back every parameter", () => {
    Object.keys(PARAMS).forEach((name) => {
      const value = otherValue(name);
      handleBridgeRequest(
        { id: 1, type: "setParams", params: { [name]: value } },
        midi
      );
      expect(readParams(useSynthStore.getState())[name], name).toBe(value);
    });
  });

  it("changes nothing when any value is out of range", () => {
    const before = useSynthStore.getState().filterEmphasis;
    expect(() =>
      handleBridgeRequest(
        {
          id: 1,
          type: "setParams",
          params: { filterEmphasis: before === 2 ? 3 : 2, filterCutoff: 9 },
        },
        midi
      )
    ).toThrow("filterCutoff");
    expect(useSynthStore.getState().filterEmphasis).toBe(before);
  });

  it("rejects unknown names and wrong types", () => {
    expect(validateParam("nope", 1)).toMatch("Unknown");
    expect(validateParam("glideOn", 1)).toMatch("true or false");
    expect(validateParam("oscillator3.waveform", "tri_saw")).toMatch("one of");
  });

  it("loads every preset", () => {
    presets.forEach(({ id }) =>
      handleBridgeRequest({ id: 1, type: "loadPreset", presetId: id }, midi)
    );
  });

  it("refuses to play while the synth is off", () => {
    useSynthStore.setState({
      audioContext: { isReady: false, error: null, context: null },
    });
    expect(() =>
      handleBridgeRequest({ id: 1, type: "noteOn", midi: 60 }, midi)
    ).toThrow("off");
    expect(midi).not.toHaveBeenCalled();
  });

  it("sends MIDI for a note", () => {
    audioOn();
    handleBridgeRequest({ id: 1, type: "noteOn", midi: 60 }, midi);
    expect(Array.from(midi.mock.calls[0][0].data)).toEqual([0x90, 60, 100]);
  });

  it("releases the sounding note last on stop all", () => {
    useSynthStore.setState({ activeKeys: "C4" });
    handleBridgeRequest({ id: 1, type: "allNotesOff" }, midi);
    expect(midi).toHaveBeenCalledTimes(128);
    expect(Array.from(midi.mock.calls[127][0].data)).toEqual([0x90, 60, 0]);
  });

  it("releases only its own held notes when the link drops", () => {
    const notes = createNoteTracker(midi);
    notes.send({ data: new Uint8Array([0x90, 60, 100]) });
    notes.send({ data: new Uint8Array([0x90, 64, 100]) });
    notes.send({ data: new Uint8Array([0x90, 64, 0]) });
    midi.mockClear();
    notes.release();
    notes.release();
    expect(midi.mock.calls.map(([m]) => Array.from(m.data))).toEqual([
      [0x90, 60, 0],
    ]);
  });

  it("rejects waveforms an oscillator does not have", () => {
    expect(validateParam("oscillator1.waveform", "rev_saw")).toMatch("one of");
    expect(validateParam("oscillator3.waveform", "rev_saw")).toBeNull();
  });

  it("reads note names", () => {
    expect(noteToMidi("C4")).toBe(60);
    expect(noteToMidi("A4")).toBe(69);
    expect(noteToMidi("Bb2")).toBe(46);
    expect(() => noteToMidi("H2")).toThrow();
    expect(() => noteToMidi(200)).toThrow();
  });
});
