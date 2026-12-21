import type { CapturedAudio } from "./types";

const TARGET_RATE = 48000;

/**
 * Linear-interpolation conversion to 48 kHz. Most browsers already run at
 * 48 kHz, in which case the input is returned untouched.
 */
export function resampleTo48k(audio: CapturedAudio): CapturedAudio {
  if (audio.sampleRate === TARGET_RATE) return audio;
  const inputLength = audio.channels[0]?.length ?? 0;
  const outputLength = Math.max(
    1,
    Math.round((inputLength * TARGET_RATE) / audio.sampleRate)
  );
  const channels = audio.channels.map((input) => {
    const output = new Float32Array(outputLength);
    const last = input.length - 1;
    for (let i = 0; i < outputLength; i++) {
      const position = (i * audio.sampleRate) / TARGET_RATE;
      const i0 = Math.floor(position);
      const i1 = Math.min(i0 + 1, last);
      const fraction = position - i0;
      const a = input[i0] ?? 0;
      const b = input[i1] ?? a;
      output[i] = a + (b - a) * fraction;
    }
    return output;
  });
  return { sampleRate: TARGET_RATE, channels };
}
