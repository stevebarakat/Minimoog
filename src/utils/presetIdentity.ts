import { presets } from "@/data/presets";
import { convertPresetToStoreFormat } from "./presetConversionUtils";
import { SETTINGS_FIELDS } from "./settingsContract";

// Performance/utility controls do not identify a sound. Modulation wheel, glide,
// tuning, mixer levels and effect controls are sound parameters when preset-defined.
export const IDENTITY_EXCLUDED = new Set(["pitchWheel", "tunerOn", "isMainActive", "auxOutput.enabled", "auxOutput.volume", "mixer.external.enabled", "mixer.external.volume"]);
const get = (object: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined, object);
/** Compare the validated partial patch, including historical transport defaults, only. */
export function matchingPresetId(candidate: unknown, state: unknown): string | null {
  if (typeof candidate !== "string") return null;
  const preset = presets.find(p => p.id === candidate);
  if (!preset) return null;
  const patch = convertPresetToStoreFormat(preset, state);
  return Object.keys(SETTINGS_FIELDS).every(path => IDENTITY_EXCLUDED.has(path) ||
    !Object.prototype.hasOwnProperty.call(patch, path.split(".")[0]) || Object.is(get(patch, path), get(state, path))) ? preset.id : null;
}
