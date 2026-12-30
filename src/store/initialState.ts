import { getPresetById } from "@/data/presets";
import { SynthState } from "./types/synth";
import { DEFAULT_SYNTH_STATE, DEFAULT_PRESET_ID } from "@/config";
import { convertPresetToStoreFormat } from "@/utils/data";
import { loadUserSettings, loadSynthSettings, loadPresetIdentity, savePresetIdentity } from "@/utils";

import { matchingPresetId } from "@/utils/presetIdentity";

function withExternalInputOff(state: SynthState): SynthState {
  return {
    ...state,
    mixer: {
      ...state.mixer,
      external: { ...state.mixer.external, enabled: false },
    },
  };
}

export function createInitialState(): SynthState {
  const options = loadUserSettings();
  let repaired = false;
  const savedSynthSettings = loadSynthSettings(() => { repaired = true; });

  // Start with the base default state
  const initialState = {
    // Runtime state (not persisted)
    audioContext: {
      isReady: false,
      error: null,
      context: null,
    },
    activeKeys: null,
    // User settings (persistent) - stored separately
    options,
    // Persistent state - use saved settings if available, otherwise defaults
    ...(savedSynthSettings || DEFAULT_SYNTH_STATE),
    // Older saved settings predate the independent master effects switch.
    effectsEnabled: savedSynthSettings?.effectsEnabled ?? true,
  };

  // If a default preset is configured and no saved settings exist, apply it
  if (DEFAULT_PRESET_ID && !savedSynthSettings) {
    const defaultPreset = getPresetById(DEFAULT_PRESET_ID);
    if (defaultPreset) {
      const presetState = convertPresetToStoreFormat(defaultPreset);
      Object.assign(initialState, presetState);
    }
  }

  const result = withExternalInputOff(initialState);
  const savedOrigin = savedSynthSettings && !repaired ? loadPresetIdentity() : null;
  result.presetId = savedSynthSettings
    ? (typeof savedOrigin === "string" ? getPresetById(savedOrigin)?.id ?? null : null)
    : matchingPresetId(DEFAULT_PRESET_ID, result);
  if (savedSynthSettings && !result.presetId) savePresetIdentity(null);
  return result;
}
