import { describe, expect, it } from "vitest";
import { calculateFrequency } from "../frequencyUtils";
import { rangeToMultiplier } from "@/components/OscillatorBank/audio/baseOscillator";

// Historical characterization, not a decision about the future clipping order.
// These cases cover the helper alone. voicePitch.test.ts characterizes what the
// voice sounds, which can change even while this helper stays the same.
describe("existing pre-footage frequency clamp", () => {
  it.each([[44100, true], [48000, true], [96000, false]] as const)("is fixed rather than sample-rate-derived (%s Hz)", (sampleRate, aboveNyquist) => {
    const upper = calculateFrequency("G9", 12, 12, 100, 0);
    expect(upper).toBe(22050);
    expect(upper * rangeToMultiplier["4"]).toBe(44100);
    expect(upper * rangeToMultiplier["4"] > sampleRate / 2).toBe(aboveNyquist);
  });
  it.each([0, 50, 100])("clips the low note after bend, before footage (wheel %s)", wheel => {
    const base = calculateFrequency("C0", 0, 0, wheel, 0);
    expect(base).toBe(20);
    expect(base * rangeToMultiplier["8"]).toBe(10);
    if (wheel !== 50) {
      const independentBend = calculateFrequency("C0", 0, 0, 50, 0) * 2 ** ((wheel - 50) * 4 / 1200);
      expect(independentBend).not.toBe(base);
    }
  });
  it("clamps control ranges before multiplying, and includes fine tuning before clipping", () => {
    expect(calculateFrequency("A4", 100, -100, 200, 0)).toBeCloseTo(440 * 2 ** (2 / 12), 12);
    expect(calculateFrequency("A4", 0, 0, 50, 2)).toBeCloseTo(440 * 2 ** (2 / 1200), 12);
    expect(calculateFrequency("C0", 0, 0, 50, 2)).toBe(20);
  });
});
