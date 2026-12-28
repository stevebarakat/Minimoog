import { typedLocalStorage } from "@yeunoia/typed-storage";
import { logger } from "./logUtils";
import { validatePersistedSettings } from "./settingsContract";
import type { SynthState } from "@/store/types/synth";

import { validatePreferences, validateOpenEffects, validatePanelPositions } from "./uiSettingsContract";
import type { Options, EffectType, PanelPositions } from "./uiSettingsContract";
import { isPlainRecord } from "./settingsPrimitives";
export type { Options, EffectType } from "./uiSettingsContract";

// UI records retain their existing independent keys and bare JSON formats.
function readValidated<T>(key: string, validate: (input: unknown) => { value: T; repaired: boolean }, serialize: (value: T) => string = JSON.stringify): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return validate(undefined).value;
    let input: unknown;
    try { input = JSON.parse(raw); } catch { input = undefined; }
    const result = validate(input);
    if (result.repaired) {
      try { localStorage.setItem(key, serialize(result.value)); }
      catch (error) { logger.warn("Unable to persist repaired UI settings:", error); }
    }
    return result.value;
  } catch (error) { logger.warn("Unable to read UI settings:", error); return validate(undefined).value; }
}
function writeRecord(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (error) { logger.warn("Unable to persist UI settings:", error); }
}

// Synth Settings Storage
export type SynthSettings = Omit<
  SynthState,
  "audioContext" | "activeKeys" | "options" | "effectsEnabled" | "presetId"
> & { effectsEnabled?: boolean };

const synthSettingsStorage = () => typedLocalStorage<
  "synth-settings",
  SynthSettings
>({
  options: {
    prefix: "minimoog",
    serializer: {
      serialize: (value) => JSON.stringify(value),
      deserialize: (value) => {
        try {
          return JSON.parse(value);
        } catch (error) {
          logger.warn("Failed to deserialize synth settings:", error);
          return null;
        }
      },
    },
  },
});

// Preferences and layout never enter the synthesizer settings record.
export function loadUserSettings(): Options { return readValidated("minimoog:options", validatePreferences); }
export function saveUserSettings(settings: unknown): void {
  const current = loadUserSettings();
  writeRecord("minimoog:options", validatePreferences({ ...current, ...(isPlainRecord(settings) ? settings : {}) }).value);
}
export function loadOpenEffects(): Set<EffectType> {
  return readValidated("minimoog:effects-open", validateOpenEffects, value => JSON.stringify([...value]));
}
export function saveOpenEffects(effects: unknown): void { writeRecord("minimoog:effects-open", [...validateOpenEffects(effects).value]); }
export function loadPanelPositions(): PanelPositions { return readValidated("minimoog:effects-positions", validatePanelPositions); }
export function savePanelPositions(positions: unknown): void { writeRecord("minimoog:effects-positions", validatePanelPositions(positions).value); }

// Preset identity is display metadata only, never a second patch snapshot.
export function loadPresetIdentity(): string | null {
  try { return localStorage.getItem("lastLoadedPresetId"); }
  catch (error) { logger.warn("Unable to read preset identity:", error); return null; }
}
export function savePresetIdentity(id: string | null): void {
  try { if (id === null) localStorage.removeItem("lastLoadedPresetId"); else localStorage.setItem("lastLoadedPresetId", id); }
  catch (error) { logger.warn("Unable to save preset identity:", error); }
}

// Synth Settings API
export function loadSynthSettings(onRepair?: () => void): SynthSettings | null {
  try {
    const raw = localStorage.getItem("minimoog:synth-settings");
    if (raw == null) return null;
    let input: unknown;
    try { input = JSON.parse(raw); } catch { input = undefined; }
    const result = validatePersistedSettings(input);
    if (result.repaired) {
      onRepair?.();
      savePresetIdentity(null);
      try { localStorage.setItem("minimoog:synth-settings", JSON.stringify(result.settings)); }
      catch (error) { logger.warn("Unable to persist repaired synth settings:", error); }
    }
    return result.settings;
  } catch (error) {
    logger.warn("Failed to load synth settings from typed storage:", error);
    return null;
  }
}

export function saveSynthSettings(settings: SynthSettings): void {
  try {
    synthSettingsStorage().set("synth-settings", settings);
  } catch (error) {
    logger.warn("Failed to save synth settings to typed storage:", error);
  }
}

export function clearSynthSettings(): void {
  try {
    synthSettingsStorage().remove("synth-settings");
  } catch (error) {
    logger.warn("Failed to clear synth settings from typed storage:", error);
  }
}

/** Attempt both removals and report partial success accurately. */
export function resetSynthSettingsResult(): { settingsCleared: boolean; identityCleared: boolean } {
  const result = { settingsCleared: false, identityCleared: false };
  for (const [key, field] of [["minimoog:synth-settings", "settingsCleared"], ["lastLoadedPresetId", "identityCleared"]] as const) {
    try { localStorage.removeItem(key); result[field] = true; }
    catch (error) { logger.warn("Unable to reset saved settings:", error); }
  }
  return result;
}
export function resetSynthSettings(): boolean {
  const result = resetSynthSettingsResult();
  return result.settingsCleared && result.identityCleared;
}
