import { presets } from "@/data/presets";
import { DEFAULT_SYNTH_STATE } from "@/config/constants";
import { convertPresetToStoreFormat } from "./presetConversionUtils";
import { sameSettings } from "./settingsContract";

/** An ID is only a display hint. Exact identity means the complete canonical-resolved factory patch. */
export function matchingPresetId(candidate: unknown, state: unknown): string | null {
  if (typeof candidate !== "string") return null;
  const preset = presets.find(p => p.id === candidate);
  if (!preset) return null;
  const expected = { ...DEFAULT_SYNTH_STATE, ...convertPresetToStoreFormat(preset) };
  return sameSettings(expected, state) ? preset.id : null;
}
