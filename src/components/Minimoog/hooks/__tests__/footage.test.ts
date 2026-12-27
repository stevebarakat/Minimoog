import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBaseOscillator, rangeToMultiplier } from "@/components/OscillatorBank/audio/baseOscillator";
import { recordingAudioContext } from "@/test/recordingAudioContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const factors = { "32": 0.25, "16": 0.5, "8": 1, "4": 2, "2": 4 };
const ranges = ["32", "16", "8", "4", "2"] as const;
describe("concert-pitch footage reference", () => {
  it("maps A4 to 440 Hz at 8 feet and doubles every adjacent footage", () => {
    expect(ranges.map(range => 440 * rangeToMultiplier[range])).toEqual([110, 220, 440, 880, 1760]);
    ranges.slice(1).forEach((range, i) => expect(rangeToMultiplier[range] / rangeToMultiplier[ranges[i]]).toBe(2));
    expect(rangeToMultiplier.lo).toBe(1 / 128);
  });
  it.each(ranges)("changes a held and gliding voice to %s without replacing sources", range => {
    const audio = recordingAudioContext();
    const voice = createBaseOscillator({ audioContext: audio.context, waveform: "triangle", range: "32" }, () => { throw new Error("No custom waveform"); });
    voice.start(440); audio.advance(5);
    const node = audio.oscillators[0];
    voice.update({ range }); audio.advance(5);
    expect(audio.effectivePitch(node)).toBeCloseTo(440 * factors[range], 10);
    voice.setFrequency(880, 2); audio.advance(500);
    const next = range === "8" ? "16" : "8";
    voice.update({ range: next }); audio.advance(5);
    expect(audio.effectivePitch(node)).toBeCloseTo(880 * factors[next], 10);
    expect(audio.oscillators).toEqual([node]);
    voice.cleanup();
  });
});
