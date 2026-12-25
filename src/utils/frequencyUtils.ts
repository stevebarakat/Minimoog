import { noteToFrequency } from "./midiUtils";
import { clampParameter } from "./audioUtils";

export const PITCH_TRANSITION = 0.003;
export const MAX_BEND_CENTS = 200;
export const MAX_MODULATION_CENTS = 150;
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;

export function pitchBendCents(wheel: number) {
  return (clampParameter(finite(wheel, 50), 0, 100) - 50) * 4;
}

export function calculateTuningRatio(masterTune: number, oscillatorTune: number, fineCents: number) {
  const semitones = clampParameter(finite(masterTune, 0), -12, 12) + clampParameter(finite(oscillatorTune, 0), -12, 12);
  return 2 ** ((semitones * 100 + clampParameter(finite(fineCents, 0), -1200, 1200)) / 1200);
}

// This guard is independent of bend. At the voice boundary, reserve enough
// headroom for the full connected +/-150 cents AND intrinsic +/-200 cents,
// after footage scaling. A base-frequency clamp alone is not a Nyquist guard.
export function clampBaseFrequency(frequency: number, range = 1, sampleRate = Infinity) {
  const ceiling = Math.min(22050, sampleRate / 2 / (range * 2 ** ((MAX_BEND_CENTS + MAX_MODULATION_CENTS + 1) / 1200)));
  return clampParameter(finite(frequency, 440), 20, ceiling);
}

/** Unbent, tuned note frequency. The graph owner also applies its context's
 * post-footage headroom bound; this helper alone does not bound effective pitch. */
export function calculateFrequency(note: string, masterTune: number, oscillatorTune: number, fineCents: number): number {
  return clampBaseFrequency(noteToFrequency(note) * calculateTuningRatio(masterTune, oscillatorTune, fineCents));
}
