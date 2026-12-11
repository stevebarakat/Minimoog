import type { CapturedAudio, RecordingBitDepth } from "./types";

const HEADER_BYTES = 44;
const PCM_FORMAT = 1;

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i++)
    view.setUint8(offset + i, value.charCodeAt(i));
}

function clampSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  if (sample > 1) return 1;
  if (sample < -1) return -1;
  return sample;
}

function sample16(sample: number): number {
  const s = clampSample(sample);
  return s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
}

function sample24(sample: number): number {
  const s = clampSample(sample);
  return s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
}

/**
 * Packs non-interleaved float channels into a RIFF/WAVE PCM file.
 * 24-bit is the default; mono and stereo are both supported and the pad
 * byte RIFF asks for is added when the data chunk has an odd length.
 */
export function encodeWav(
  audio: CapturedAudio,
  bitDepth: RecordingBitDepth = 24
): Uint8Array {
  const channels = audio.channels.length;
  if (channels < 1) throw new Error("Cannot encode a WAV with no channels");
  const frames = audio.channels[0].length;
  if (audio.channels.some((channel) => channel.length !== frames))
    throw new Error("Every channel must have the same number of frames");

  const bytesPerSample = bitDepth / 8;
  const dataSize = frames * channels * bytesPerSample;
  const pad = dataSize % 2 === 1 ? 1 : 0;
  const bytes = new Uint8Array(HEADER_BYTES + dataSize + pad);
  const view = new DataView(bytes.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize + pad, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, PCM_FORMAT, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = HEADER_BYTES;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = audio.channels[channel][frame];
      if (bitDepth === 16) {
        view.setInt16(offset, sample16(sample), true);
        offset += 2;
      } else {
        const value = sample24(sample);
        view.setUint8(offset, value & 0xff);
        view.setUint8(offset + 1, (value >> 8) & 0xff);
        view.setUint8(offset + 2, (value >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return bytes;
}
