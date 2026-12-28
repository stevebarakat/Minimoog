import type { Preset } from "@/data/presets";
import type { SynthState } from "@/store/types/synth";
import { DEFAULT_SYNTH_STATE, SYNTH_CONFIG } from "@/config/constants";
import { isPlainRecord } from "./settingsPrimitives";
import { validatePersistedSettings, validateSettingsPatch } from "./settingsContract";

const groups: Record<string, Record<string, string>> = {
  controllers: { tune: "masterTune", glideTime: "glideTime", modMix: "modMix", osc3FilterEgSwitch: "osc3FilterEgSwitch", noiseLfoSwitch: "noiseLfoSwitch", oscillatorModulationOn: "oscillatorModulationOn", osc3Control: "osc3Control", keyboardControl1: "keyboardControl1", keyboardControl2: "keyboardControl2" },
  filter: Object.fromEntries(["filterCutoff", "filterEmphasis", "filterContourAmount", "filterAttack", "filterDecay", "filterSustain", "filterModulationOn"].map(key => [key, key])),
  loudness: Object.fromEntries(["loudnessAttack", "loudnessDecay", "loudnessSustain"].map(key => [key, key])),
  sidePanel: Object.fromEntries(["glideOn", "decaySwitchOn", "lfoRate", "lfoWaveform", "modWheel"].map(key => [key, key])),
};
const owns = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

/** Preset-format adapter; domains and nested reconstruction belong to the shared contract. */
export function convertPresetToStoreFormat(input: unknown, base: unknown = DEFAULT_SYNTH_STATE): Partial<SynthState> {
  if (!isPlainRecord(input)) return {};
  const raw: Record<string, unknown> = {};
  for (const [group, fields] of Object.entries(groups)) {
    if (!owns(input, group)) continue;
    const source = input[group];
    for (const [external, internal] of Object.entries(fields)) {
      if (!isPlainRecord(source)) raw[internal] = null;
      else if (owns(source, external)) raw[internal] = source[external];
    }
  }
  if (owns(input, "mainVolume")) raw.mainVolume = input.mainVolume;
  const fullLegacyPreset = Object.keys(groups).every(key => owns(input, key)) && owns(input, "oscillators") && owns(input, "mainVolume");
  if (fullLegacyPreset) raw.effectsEnabled = true;
  if (owns(input, "effects")) {
    const effects = input.effects;
    if (isPlainRecord(effects)) {
      if (owns(effects, "enabled")) raw.effectsEnabled = effects.enabled;
      if (owns(effects, "volume")) raw.effectsVolume = effects.volume;
      for (const key of ["delay", "reverb"] as const) if (owns(effects, key)) {
        const value = effects[key];
        // Preserve configured missing-effect defaults for complete historical presets.
        const defaults = key === "delay" ? { mix: SYNTH_CONFIG.DELAY.MIX.DEFAULT, time: SYNTH_CONFIG.DELAY.TIME.DEFAULT, feedback: SYNTH_CONFIG.DELAY.FEEDBACK.DEFAULT } : { mix: SYNTH_CONFIG.REVERB.MIX.DEFAULT, tone: SYNTH_CONFIG.REVERB.TONE.DEFAULT };
        raw[key] = fullLegacyPreset && isPlainRecord(value) ? { ...defaults, ...value } : value;
      }
    } else { raw.effectsEnabled = null; raw.effectsVolume = null; raw.delay = null; raw.reverb = null; }
  }
  // Historical oscillators containers could contain any persistent setting and had final precedence.
  if (owns(input, "oscillators")) {
    const source = input.oscillators;
    for (const key of isPlainRecord(source) ? Object.keys(DEFAULT_SYNTH_STATE) : ["oscillator1", "oscillator2", "oscillator3", "mixer"]) {
      if (!isPlainRecord(source)) raw[key] = null;
      else if (owns(source, key)) raw[key] = source[key];
    }
  }
  return validateSettingsPatch(raw, base).patch;
}

/** Validate persistent settings before producing inert preset data (never an importer). */
export function convertStateToPresetFormat(
  input: unknown,
  id: string,
  name: string,
  description: string,
  category: string
): Preset {
  const state = validatePersistedSettings(input).settings;
  return {
    id,
    name,
    description,
    category,
    controllers: {
      tune: state.masterTune || 0,
      glideTime: state.glideTime || 0,
      modMix: state.modMix || 0,
      osc3FilterEgSwitch: state.osc3FilterEgSwitch || false,
      noiseLfoSwitch: state.noiseLfoSwitch || false,
      oscillatorModulationOn: state.oscillatorModulationOn || false,
      osc3Control: state.osc3Control || false,
      keyboardControl1: state.keyboardControl1 || false,
      keyboardControl2: state.keyboardControl2 || false,
    },
    filter: {
      filterCutoff: state.filterCutoff || 0,
      filterEmphasis: state.filterEmphasis || 0,
      filterContourAmount: state.filterContourAmount || 0,
      filterAttack: state.filterAttack || 0,
      filterDecay: state.filterDecay || 0,
      filterSustain: state.filterSustain || 0,
      filterModulationOn: state.filterModulationOn || false,
    },
    loudness: {
      loudnessAttack: state.loudnessAttack || 0,
      loudnessDecay: state.loudnessDecay || 0,
      loudnessSustain: state.loudnessSustain || 0,
    },
    oscillators: {
      oscillator1: state.oscillator1,
      oscillator2: state.oscillator2,
      oscillator3: state.oscillator3,
      mixer: state.mixer,
    },
    sidePanel: {
      glideOn: state.glideOn || false,
      decaySwitchOn: state.decaySwitchOn || false,
      lfoRate: state.lfoRate || 0,
      lfoWaveform: state.lfoWaveform || "triangle",
      modWheel: state.modWheel || 0,
    },
    mainVolume: state.mainVolume || 0,
    effects: {
      enabled: state.effectsEnabled ?? true,
      ...(state.effectsVolume !== undefined && {
        volume: state.effectsVolume,
      }),
      ...(state.delay && {
        delay: {
          enabled: state.delay.enabled,
          mix: state.delay.mix || 0,
          time: state.delay.time || 0,
          feedback: state.delay.feedback || 0,
        },
      }),
      ...(state.reverb && {
        reverb: {
          enabled: state.reverb.enabled,
          mix: state.reverb.mix || 0,
          tone: state.reverb.tone || 0,
        },
      }),
    },
  };
}
