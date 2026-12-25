import { renderHook } from "@testing-library/react";
import { describe, expect, it, type Mock } from "vitest";
import { useCoreAudioNodes } from "../useCoreAudioNodes";

type ScheduledParam = AudioParam & { setValueAtTime: Mock };

function lastScheduledValue(param: AudioParam) {
  const { calls } = (param as ScheduledParam).setValueAtTime.mock;
  return calls[calls.length - 1]?.[0];
}

function renderCoreNodes() {
  const context = new AudioContext();
  const { result } = renderHook(() => useCoreAudioNodes(context));
  return result.current;
}

describe("useCoreAudioNodes", () => {
  it("keeps the loudness VCA closed until a note opens it", () => {
    const { loudnessEnvelopeGain } = renderCoreNodes();

    expect(loudnessEnvelopeGain).not.toBeNull();
    expect(lastScheduledValue(loudnessEnvelopeGain!.gain)).toBe(0);
  });

  it("opens the master gain so notes can be heard", () => {
    const { masterGain } = renderCoreNodes();

    expect(masterGain).not.toBeNull();
    expect(lastScheduledValue(masterGain!.gain)).toBe(1);
  });
});
