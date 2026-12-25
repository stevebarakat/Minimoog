import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCoreAudioNodes } from "../useCoreAudioNodes";

// Reuse native-style setter semantics: .value also queues a set at now.
import { recordingAudioContext } from "@/test/recordingAudioContext";

function renderCoreNodes() {
  const audio = recordingAudioContext();
  const { result } = renderHook(() => useCoreAudioNodes(audio.context));
  return { ...result.current, lastScheduledValue(param: AudioParam) {
    const sets = audio.param(param).calls.filter(call => call.method === "set");
    return sets[sets.length - 1]?.value;
  } };
}

describe("useCoreAudioNodes", () => {
  it("keeps the loudness VCA closed until a note opens it", () => {
    const { loudnessEnvelopeGain, lastScheduledValue } = renderCoreNodes();

    expect(loudnessEnvelopeGain).not.toBeNull();
    expect(lastScheduledValue(loudnessEnvelopeGain!.gain)).toBe(0);
    expect(loudnessEnvelopeGain!.gain.value).toBe(0);
  });

  it("opens the master gain so notes can be heard", () => {
    const { masterGain, lastScheduledValue } = renderCoreNodes();

    expect(masterGain).not.toBeNull();
    expect(lastScheduledValue(masterGain!.gain)).toBe(1);
  });
});
