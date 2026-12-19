import { describe, expect, it } from "vitest";
import { resampleTo48k } from "../resample";
import type { CapturedAudio } from "../types";

function sine(frequency: number, sampleRate: number, seconds: number) {
  const length = Math.round(sampleRate * seconds);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++)
    data[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  return data;
}

function upwardZeroCrossings(data: Float32Array): number {
  let count = 0;
  for (let i = 1; i < data.length; i++)
    if (data[i - 1] <= 0 && data[i] > 0) count++;
  return count;
}

describe("resampleTo48k", () => {
  it("returns the same audio when it is already 48 kHz", () => {
    const input: CapturedAudio = {
      sampleRate: 48000,
      channels: [new Float32Array([0.1, 0.2])],
    };
    expect(resampleTo48k(input)).toBe(input);
  });

  it("keeps a 440 Hz tone at 440 Hz after 44.1 -> 48 kHz", () => {
    const input: CapturedAudio = {
      sampleRate: 44100,
      channels: [sine(440, 44100, 1)],
    };
    const output = resampleTo48k(input);
    expect(output.sampleRate).toBe(48000);
    const measured = upwardZeroCrossings(output.channels[0]);
    expect(Math.abs(measured - 440)).toBeLessThanOrEqual(2);
  });

  it("rounds the output length from the rate ratio", () => {
    const input: CapturedAudio = {
      sampleRate: 44100,
      channels: [new Float32Array(1000)],
    };
    expect(resampleTo48k(input).channels[0].length).toBe(
      Math.round((1000 * 48000) / 44100)
    );
  });

  it("keeps every channel and its length", () => {
    const input: CapturedAudio = {
      sampleRate: 32000,
      channels: [sine(440, 32000, 0.1), sine(220, 32000, 0.1)],
    };
    const output = resampleTo48k(input);
    expect(output.channels).toHaveLength(2);
    expect(output.channels[0].length).toBe(output.channels[1].length);
    expect(output.channels[1][0]).toBeCloseTo(0, 5);
  });

  it("never returns an empty channel for an empty input", () => {
    const output = resampleTo48k({
      sampleRate: 44100,
      channels: [new Float32Array(0)],
    });
    expect(output.channels[0].length).toBe(1);
  });
});
