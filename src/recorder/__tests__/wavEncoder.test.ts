import { describe, expect, it } from "vitest";
import { encodeWav } from "../wavEncoder";
import type { CapturedAudio } from "../types";

function audio(values: number[][], sampleRate = 48000): CapturedAudio {
  return { sampleRate, channels: values.map((v) => Float32Array.from(v)) };
}

function text(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

function u16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(
    offset,
    true
  );
}

function u32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
    offset,
    true
  );
}

function int24(bytes: Uint8Array, offset: number): number {
  let value = bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
  if (value & 0x800000) value -= 0x1000000;
  return value;
}

describe("encodeWav", () => {
  it("writes a 44-byte 24-bit stereo header", () => {
    const wav = encodeWav(audio([new Array(10).fill(0), new Array(10).fill(0)]));
    expect(wav.length).toBe(44 + 10 * 2 * 3);
    expect(text(wav, 0, 4)).toBe("RIFF");
    expect(u32(wav, 4)).toBe(36 + 10 * 2 * 3);
    expect(text(wav, 8, 4)).toBe("WAVE");
    expect(text(wav, 12, 4)).toBe("fmt ");
    expect(u32(wav, 16)).toBe(16);
    expect(u16(wav, 20)).toBe(1);
    expect(u16(wav, 22)).toBe(2);
    expect(u32(wav, 24)).toBe(48000);
    expect(u32(wav, 28)).toBe(48000 * 2 * 3);
    expect(u16(wav, 32)).toBe(2 * 3);
    expect(u16(wav, 34)).toBe(24);
    expect(text(wav, 36, 4)).toBe("data");
    expect(u32(wav, 40)).toBe(10 * 2 * 3);
  });

  it("packs 16-bit samples at both ends of the range", () => {
    const wav = encodeWav(audio([[-1, 0, 1]]), 16);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getInt16(44, true)).toBe(-0x8000);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(0x7fff);
  });

  it("packs 24-bit samples at both ends of the range", () => {
    const wav = encodeWav(audio([[-1, 0, 1]]), 24);
    expect(int24(wav, 44)).toBe(-0x800000);
    expect(int24(wav, 47)).toBe(0);
    expect(int24(wav, 50)).toBe(0x7fffff);
  });

  it("turns NaN and Infinity into silence", () => {
    const wav = encodeWav(audio([[Number.NaN, Infinity, -Infinity]]), 16);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(0);
  });

  it("clamps values outside -1..1", () => {
    const wav = encodeWav(audio([[2, -2]]), 16);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(-0x8000);
  });

  it("interleaves left and right in channel order", () => {
    const wav = encodeWav(audio([[0.5, -0.5], [0.25, -0.25]]), 24);
    expect(int24(wav, 44)).toBe(Math.round(0.5 * 0x7fffff));
    expect(int24(wav, 47)).toBe(Math.round(0.25 * 0x7fffff));
    expect(int24(wav, 50)).toBe(Math.round(-0.5 * 0x800000));
    expect(int24(wav, 53)).toBe(Math.round(-0.25 * 0x800000));
  });

  it("adds the RIFF pad byte when the data size is odd", () => {
    const wav = encodeWav(audio([[0.25]]), 24);
    expect(u32(wav, 40)).toBe(3);
    expect(wav.length).toBe(48);
    expect(wav[47]).toBe(0);
    expect(u32(wav, 4)).toBe(36 + 3 + 1);
  });

  it("always ends with an even number of bytes", () => {
    for (const bitDepth of [16, 24] as const) {
      for (const channels of [1, 2] as const) {
        for (const frames of [1, 2, 3, 4]) {
          const wav = encodeWav(
            audio(Array.from({ length: channels }, () => new Array(frames).fill(0.1))),
            bitDepth
          );
          expect(wav.length % 2, `${bitDepth}/${channels}/${frames}`).toBe(0);
        }
      }
    }
  });
});
