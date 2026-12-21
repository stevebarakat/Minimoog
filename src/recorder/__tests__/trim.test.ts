import { describe, expect, it } from "vitest";
import { trimSilence } from "../trim";
import type { CapturedAudio } from "../types";

const RATE = 48000;

function audio(...channels: Float32Array[]): CapturedAudio {
  return { sampleRate: RATE, channels };
}

function quiet(length: number) {
  return new Float32Array(length);
}

function loud(length: number, value = 0.5) {
  return new Float32Array(length).fill(value);
}

function joined(...parts: Float32Array[]) {
  const output = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

describe("trimSilence", () => {
  it("cuts the lead-in to 10 ms of pre-roll before the first sample", () => {
    const input = audio(joined(quiet(9600), loud(9600), quiet(28800)));
    const output = trimSilence(input);
    expect(output.channels[0].length).toBeGreaterThan(0);
    // 10 ms at 48 kHz is 480 samples.
    const firstLoud = Array.from(output.channels[0]).findIndex((v) => v > 0.1);
    expect(firstLoud).toBe(480);
  });

  it("keeps the tail until 100 ms after the last sample and then stops", () => {
    const input = audio(joined(quiet(9600), loud(9600), quiet(28800)));
    const output = trimSilence(input);
    expect(output.channels[0].length).toBe(9600 + 4800 + 480);
    // The last 100 ms are the pad (silence).
    expect(output.channels[0][output.channels[0].length - 1]).toBe(0);
  });

  it("clamps the tail pad to the end of the take", () => {
    const input = audio(joined(quiet(480), loud(960)));
    const output = trimSilence(input);
    expect(output.channels[0].length).toBe(480 + 960);
  });

  it("uses one shared window across stereo channels", () => {
    const left = joined(quiet(4800), loud(960), quiet(42240));
    const right = quiet(48000);
    const output = trimSilence(audio(left, right));
    expect(output.channels[0].length).toBeGreaterThan(0);
    expect(output.channels[0].length).toBe(output.channels[1].length);
  });

  it("keeps a quiet channel that is not above the gate when the other is", () => {
    const right = joined(quiet(9600), loud(960), quiet(37440));
    const output = trimSilence(audio(quiet(48000), right));
    expect(output.channels[0].length).toBe(output.channels[1].length);
    expect(output.channels[0].some((v) => v > 0)).toBe(false);
    expect(output.channels[1].some((v) => v > 0)).toBe(true);
  });

  it("works on a mono take", () => {
    const output = trimSilence(audio(joined(quiet(480), loud(480), quiet(480))));
    expect(output.channels).toHaveLength(1);
    expect(output.channels[0].length).toBe(480 + 480 + 480);
  });

  it("returns empty channels when nothing is above -60 dBFS", () => {
    const output = trimSilence(audio(quiet(48000), quiet(48000)));
    expect(output.channels[0]).toHaveLength(0);
    expect(output.channels[1]).toHaveLength(0);
  });

  it("uses the max across channels so a mono take has a gate", () => {
    const output = trimSilence(audio(joined(quiet(9600), loud(10), quiet(100))));
    expect(output.channels[0].length).toBe(9710 - 9120);
    expect(output.sampleRate).toBe(RATE);
  });
});
