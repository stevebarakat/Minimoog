import type { CapturedAudio } from "./types";

export type TrimOptions = {
  thresholdDb?: number;
  preRollMs?: number;
  tailPadMs?: number;
};

/**
 * Cuts the quiet lead-in and the quiet tail of a take. The gate is shared by
 * every channel, so a stereo take keeps both sides of a sound that only
 * appears on one side.
 */
export function trimSilence(
  audio: CapturedAudio,
  {
    thresholdDb = -60,
    preRollMs = 10,
    tailPadMs = 100,
  }: TrimOptions = {}
): CapturedAudio {
  const length = audio.channels[0]?.length ?? 0;
  const gate = 10 ** (thresholdDb / 20);

  let first = -1;
  let last = -1;
  for (let i = 0; i < length; i++) {
    let peak = 0;
    for (const channel of audio.channels) {
      const value = Math.abs(channel[i]);
      if (value > peak) peak = value;
    }
    if (peak > gate) {
      if (first === -1) first = i;
      last = i;
    }
  }

  if (first === -1) {
    return {
      sampleRate: audio.sampleRate,
      channels: audio.channels.map(() => new Float32Array(0)),
    };
  }

  const preRoll = Math.round((preRollMs / 1000) * audio.sampleRate);
  const tailPad = Math.round((tailPadMs / 1000) * audio.sampleRate);
  const start = Math.max(0, first - preRoll);
  const end = Math.min(length, last + 1 + tailPad);

  // Views keep the peak memory down: the encoder only reads these samples.
  return {
    sampleRate: audio.sampleRate,
    channels: audio.channels.map((channel) => channel.subarray(start, end)),
  };
}
