// Shared numeric domains: external validation and internal brands use the same limits.
export const SETTING_RANGES = {
  frequency: [-12, 12], volume: [0, 10], filterCutoff: [-5, 5],
  filterEmphasis: [0, 10], pitchWheel: [0, 100], modWheel: [0, 100],
  masterTune: [-12, 12], filterContour: [0, 10], filterEnvelope: [0, 10],
  lfoRate: [0, 10], modMix: [0, 10], glideTime: [0, 10],
  externalInputVolume: [0, 10], noiseVolume: [0, 10], octave: [0, 3],
} as const;
export function numberInRange(value: unknown, range: readonly [number, number]): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= range[0] && value <= range[1];
}
export function parseCompleteNumber(value: string): number | undefined {
  // Bound regex/backtracking and trim work before examining untrusted numeric text.
  if (value.length > 64) return;
  const text = value.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
export const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
