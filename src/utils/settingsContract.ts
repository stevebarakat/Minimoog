import { DEFAULT_SYNTH_STATE } from "@/config/constants";
import type { SynthState } from "@/store/types/synth";
import { numberInRange, SETTING_RANGES } from "./settingsPrimitives";
export type PersistentSettings = Omit<SynthState, "audioContext" | "activeKeys" | "options">;
type Validator = (value: unknown) => boolean;
const numeric = (domain: keyof typeof SETTING_RANGES): Validator => value => numberInRange(value, SETTING_RANGES[domain]);
const boolean: Validator = value => typeof value === "boolean";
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
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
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
