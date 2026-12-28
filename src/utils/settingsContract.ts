import { DEFAULT_SYNTH_STATE } from "@/config/constants";
import type { SynthState } from "@/store/types/synth";
import { numberInRange, SETTING_RANGES, isBoolean, isPlainRecord } from "./settingsPrimitives";
export type PersistentSettings = Omit<SynthState, "audioContext" | "activeKeys" | "options" | "presetId">;
type Validator = (value: unknown) => boolean;
const numeric = (domain: keyof typeof SETTING_RANGES): Validator => value => numberInRange(value, SETTING_RANGES[domain]);
const boolean: Validator = isBoolean;
const enumeration = (...values: string[]): Validator => value => typeof value === "string" && values.includes(value);
const oscillator = (prefix: string): Record<string, Validator> => ({
  [`${prefix}.waveform`]: enumeration("triangle", "tri_saw", "sawtooth", "rev_saw", "pulse1", "pulse2", "pulse3"),
  [`${prefix}.range`]: enumeration("32", "16", "8", "4", "2", "lo"),
  [`${prefix}.frequency`]: numeric("frequency"), [`${prefix}.volume`]: numeric("volume"), [`${prefix}.enabled`]: boolean,
});
export const SETTINGS_FIELDS: Readonly<Record<string, Validator>> = {
  ...oscillator("oscillator1"), ...oscillator("oscillator2"), ...oscillator("oscillator3"),
  pitchWheel: numeric("pitchWheel"), modWheel: numeric("modWheel"), masterTune: numeric("masterTune"),
  mainVolume: numeric("volume"), isMainActive: boolean, glideOn: boolean, glideTime: numeric("glideTime"),
  filterType: enumeration("huovilainen"), filterCutoff: numeric("filterCutoff"), filterEmphasis: numeric("filterEmphasis"),
  filterContourAmount: numeric("filterContour"), filterAttack: numeric("filterEnvelope"), filterDecay: numeric("filterEnvelope"), filterSustain: numeric("filterEnvelope"),
  loudnessAttack: numeric("filterEnvelope"), loudnessDecay: numeric("filterEnvelope"), loudnessSustain: numeric("filterEnvelope"),
  filterModulationOn: boolean, keyboardControl1: boolean, keyboardControl2: boolean, oscillatorModulationOn: boolean,
  lfoWaveform: enumeration("triangle", "square"), lfoRate: numeric("lfoRate"), osc3Control: boolean, modMix: numeric("modMix"),
  osc3FilterEgSwitch: boolean, noiseLfoSwitch: boolean, tunerOn: boolean, decaySwitchOn: boolean,
  "mixer.noise.enabled": boolean, "mixer.noise.volume": numeric("noiseVolume"), "mixer.noise.noiseType": enumeration("white", "pink"),
  "mixer.external.enabled": boolean, "mixer.external.volume": numeric("externalInputVolume"),
  "auxOutput.enabled": boolean, "auxOutput.volume": numeric("volume"), effectsEnabled: boolean, effectsVolume: numeric("volume"),
  "delay.enabled": boolean, "delay.time": numeric("filterEnvelope"), "delay.mix": numeric("volume"), "delay.feedback": numeric("volume"),
  "reverb.enabled": boolean, "reverb.mix": numeric("volume"), "reverb.tone": numeric("filterEnvelope"),
};
const record = isPlainRecord;
// Only the default shape is traversed. Unknown/runtime/prototype keys cannot enter state.
export function validatePersistedSettings(input: unknown): { settings: PersistentSettings; repaired: boolean } {
  let repaired = false;
  function rebuild(defaults: Record<string, unknown>, raw: unknown, prefix = ""): Record<string, unknown> {
    const source = record(raw) ? raw : {};
    if (!record(raw) || Object.keys(source).some(key => !Object.prototype.hasOwnProperty.call(defaults, key))) repaired = true;
    return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const value = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
      if (record(fallback)) return [key, rebuild(fallback, value, path)];
      if (SETTINGS_FIELDS[path]?.(value)) return [key, value];
      repaired = true;
      return [key, fallback];
    }));
  }
  // The validated result is built solely from the canonical shape and checked leaves.
  const settings = rebuild(DEFAULT_SYNTH_STATE, input) as PersistentSettings;
  if (settings.mixer.external.enabled) repaired = true;
  settings.mixer.external.enabled = false;
  return { settings, repaired };
}


/** Validate an external partial patch. Present nested roots are completed from the safe current patch. */
export function validateSettingsPatch(input: unknown, base: unknown = DEFAULT_SYNTH_STATE): { patch: Partial<PersistentSettings>; repaired: boolean } {
  const current = validatePersistedSettings(base).settings;
  let repaired = !record(input);
  function overlay(defaults: Record<string, unknown>, source: Record<string, unknown>, previous: Record<string, unknown>, prefix = ""): Record<string, unknown> {
    if (Object.keys(source).some(key => !Object.prototype.hasOwnProperty.call(defaults, key))) repaired = true;
    const result: Record<string, unknown> = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
      const path = prefix ? prefix + "." + key : key, value = source[key];
      if (record(fallback)) {
        if (record(value)) result[key] = { ...(previous[key] as Record<string, unknown>), ...overlay(fallback, value, previous[key] as Record<string, unknown>, path) };
        else { repaired = true; result[key] = structuredClone(fallback); }
      } else if (SETTINGS_FIELDS[path](value)) result[key] = value;
      else { repaired = true; result[key] = fallback; }
    }
    return result;
  }
  const patch = overlay(DEFAULT_SYNTH_STATE, record(input) ? input : {}, current) as Partial<PersistentSettings>;
  if (patch.mixer) { if (patch.mixer.external.enabled) repaired = true; patch.mixer.external.enabled = false; }
  return { patch, repaired };
}

/** Compare only setting leaves, never runtime state or action functions. */
export function sameSettings(a: unknown, b: unknown): boolean {
  const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((v, key) => record(v) ? v[key] : undefined, value);
  return Object.keys(SETTINGS_FIELDS).every(path => Object.is(get(a, path), get(b, path)));
}
