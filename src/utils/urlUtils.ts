import type { SynthState } from "@/store/types/synth";
import { DEFAULT_SYNTH_STATE } from "@/config/constants";
import { SETTINGS_FIELDS, validatePersistedSettings } from "./settingsContract";
import { parseCompleteNumber } from "./settingsPrimitives";
export type PersistentSynthState = Omit<SynthState, "audioContext" | "activeKeys" | "options" | "presetId">;
// Transport names/defaults are compatibility policy, not another validation schema.
export const URL_FIELDS: Readonly<Record<string,string>> = {
  "osc1_waveform": "oscillator1.waveform",
  "osc1_freq": "oscillator1.frequency",
  "osc1_range": "oscillator1.range",
  "osc1_enabled": "oscillator1.enabled",
  "osc1_volume": "oscillator1.volume",
  "osc2_waveform": "oscillator2.waveform",
  "osc2_freq": "oscillator2.frequency",
  "osc2_range": "oscillator2.range",
  "osc2_enabled": "oscillator2.enabled",
  "osc2_volume": "oscillator2.volume",
  "osc3_waveform": "oscillator3.waveform",
  "osc3_freq": "oscillator3.frequency",
  "osc3_range": "oscillator3.range",
  "osc3_enabled": "oscillator3.enabled",
  "osc3_volume": "oscillator3.volume",
  "mix_noise_enabled": "mixer.noise.enabled",
  "mix_noise_vol": "mixer.noise.volume",
  "mix_noise_type": "mixer.noise.noiseType",
  "mix_ext_vol": "mixer.external.volume",
  "filter_type": "filterType",
  "filter_cutoff": "filterCutoff",
  "filter_emphasis": "filterEmphasis",
  "filter_contour": "filterContourAmount",
  "filter_attack": "filterAttack",
  "filter_decay": "filterDecay",
  "filter_sustain": "filterSustain",
  "filter_mod_on": "filterModulationOn",
  "loudness_attack": "loudnessAttack",
  "loudness_decay": "loudnessDecay",
  "loudness_sustain": "loudnessSustain",
  "lfo_waveform": "lfoWaveform",
  "lfo_rate": "lfoRate",
  "mod_mix": "modMix",
  "osc_mod_on": "oscillatorModulationOn",
  "glide_on": "glideOn",
  "glide_time": "glideTime",
  "main_volume": "mainVolume",
  "main_active": "isMainActive",
  "keyboard_control1": "keyboardControl1",
  "keyboard_control2": "keyboardControl2",
  "osc3_control": "osc3Control",
  "osc3_filter_eg": "osc3FilterEgSwitch",
  "noise_lfo_switch": "noiseLfoSwitch",
  "decay_switch": "decaySwitchOn",
  "master_tune": "masterTune",
  "pitch_wheel": "pitchWheel",
  "mod_wheel": "modWheel",
  "tuner_on": "tunerOn",
  "aux_enabled": "auxOutput.enabled",
  "aux_volume": "auxOutput.volume",
  "effects_enabled": "effectsEnabled",
  "effects_volume": "effectsVolume",
  "delay_enabled": "delay.enabled",
  "delay_mix": "delay.mix",
  "delay_time": "delay.time",
  "delay_feedback": "delay.feedback",
  "reverb_enabled": "reverb.enabled",
  "reverb_mix": "reverb.mix",
  "reverb_tone": "reverb.tone",
};
const NUMBER_DEFAULTS: Readonly<Record<string,number>> = {
  "mix_noise_vol": 0,
  "mix_ext_vol": 0,
  "filter_cutoff": 3.9,
  "filter_emphasis": 0,
  "filter_contour": 4.71,
  "filter_attack": 0.3,
  "filter_decay": 0,
  "filter_sustain": 4.5,
  "loudness_attack": 0.5,
  "loudness_decay": 0,
  "loudness_sustain": 5,
  "lfo_rate": 5,
  "mod_mix": 0,
  "glide_time": 0.1,
  "main_volume": 2.5,
  "master_tune": 0,
  "pitch_wheel": 50,
  "mod_wheel": 50,
  "aux_volume": 0,
  "effects_volume": 7,
  "delay_mix": 0,
  "delay_time": 4,
  "delay_feedback": 0,
  "reverb_mix": 0,
  "reverb_tone": 5,
  "osc1_freq": 0,
  "osc1_volume": 5,
  "osc2_freq": 0,
  "osc2_volume": 5,
  "osc3_freq": 0,
  "osc3_volume": 5,
};
const LEGACY_GROUPS: ReadonlyArray<readonly [string,readonly string[]]> = [
  ["osc1_waveform", ["osc1_waveform","osc1_freq","osc1_range","osc1_enabled","osc1_volume"]],
  ["osc2_waveform", ["osc2_waveform","osc2_freq","osc2_range","osc2_enabled","osc2_volume"]],
  ["osc3_waveform", ["osc3_waveform","osc3_freq","osc3_range","osc3_enabled","osc3_volume"]],
  ["mix_noise_enabled", ["mix_noise_enabled","mix_noise_vol","mix_noise_type","mix_ext_vol"]],
  ["filter_cutoff", ["filter_type","filter_cutoff","filter_emphasis","filter_contour","filter_attack","filter_decay","filter_sustain","filter_mod_on"]],
  ["loudness_attack", ["loudness_attack","loudness_decay","loudness_sustain"]],
  ["lfo_waveform", ["lfo_waveform","lfo_rate","mod_mix","osc_mod_on"]],
  ["glide_on", ["glide_on","glide_time"]],
  ["main_volume", ["main_volume","main_active"]],
  ["keyboard_control1", ["keyboard_control1","keyboard_control2"]],
  ["osc3_control", ["osc3_control","osc3_filter_eg"]],
  ["noise_lfo_switch", ["noise_lfo_switch","decay_switch"]],
  ["master_tune", ["master_tune","pitch_wheel","mod_wheel"]],
  ["tuner_on", ["tuner_on"]],
  ["aux_enabled", ["aux_enabled","aux_volume"]],
  ["effects_volume", ["effects_volume"]],
  ["delay_enabled", ["delay_enabled","delay_mix","delay_time","delay_feedback"]],
  ["reverb_enabled", ["reverb_enabled","reverb_mix","reverb_tone"]],
  ["effects_enabled", ["effects_enabled"]],
];
function get(object: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) =>
    value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined, object);
}

function put(object: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split(".");
  let parent = object;
  for (const key of keys.slice(0, -1)) {
    if (!parent[key]) parent[key] = {};
    parent = parent[key] as Record<string, unknown>;
  }
  parent[keys[keys.length - 1]] = value;
}

function fallback(key: string): unknown {
  if (key in NUMBER_DEFAULTS) return NUMBER_DEFAULTS[key];
  const value = get(DEFAULT_SYNTH_STATE, URL_FIELDS[key]);
  return typeof value === "boolean" ? key === "effects_enabled" : value;
}

function decodeField(params: URLSearchParams, key: string): unknown {
  const defaultValue = fallback(key), raw = params.get(key);
  let value: unknown = raw;
  if (typeof defaultValue === "number") value = raw === null ? undefined : parseCompleteNumber(raw);
  if (typeof defaultValue === "boolean") value = raw === "true" ? true : raw === "false" ? false : undefined;
  return SETTINGS_FIELDS[URL_FIELDS[key]](value) ? value : defaultValue;
}

type URLSettingsResult = {
  status: "none" | "ok" | "unsupported";
  state?: Partial<SynthState>;
  version?: 0 | 1;
};

export function decodeURLSettings(
  search = window.location.search,
  base: unknown = DEFAULT_SYNTH_STATE,
): URLSettingsResult {
  const params = new URLSearchParams(search);
  if (!params.toString()) return { status: "none" };
  const versions = params.getAll("v");
  const version = versions.length === 0 || (versions.length === 1 && versions[0] === "0")
    ? 0 : versions.length === 1 && versions[0] === "1" ? 1 : undefined;
  if (version === undefined) return { status: "unsupported" };

  const patch: Record<string, unknown> = {};
  if (version === 0) {
    // An unversioned orphan field must remain ignored, even if it is individually valid.
    for (const [gate, keys] of LEGACY_GROUPS) {
      if (params.has(gate)) {
        for (const key of keys) put(patch, URL_FIELDS[key], decodeField(params, key));
      }
    }
    if (!params.has("effects_enabled") && Object.keys(patch).length) patch.effectsEnabled = true;
  } else {
    const safeBase = validatePersistedSettings(base).settings;
    for (const key of Object.keys(URL_FIELDS)) {
      if (!params.has(key)) continue;
      const path = URL_FIELDS[key], root = path.split(".")[0];
      // loadPreset replaces nested objects. Fill their missing siblings before that boundary.
      if (path.includes(".") && !patch[root]) patch[root] = structuredClone(get(safeBase, root));
      put(patch, path, decodeField(params, key));
    }
  }
  // No transport field can enable external input, including a partial mixer link.
  if (patch.mixer) (patch.mixer as { external: { enabled: boolean } }).external.enabled = false;
  return { status: "ok", version, state: patch as Partial<SynthState> };
}

export function loadStateFromURL(): Partial<SynthState> | null {
  return decodeURLSettings().state ?? null;
}

export function saveStateToURL(input: unknown): string {
  const state = validatePersistedSettings(input).settings;
  const params = new URLSearchParams();

  // Save oscillator settings
  params.set("osc1_waveform", state.oscillator1.waveform);
  params.set("osc1_freq", state.oscillator1.frequency.toString());
  params.set("osc1_range", state.oscillator1.range);
  params.set("osc1_enabled", state.oscillator1.enabled.toString());
  params.set("osc1_volume", state.oscillator1.volume.toString());
  params.set("osc2_waveform", state.oscillator2.waveform);
  params.set("osc2_freq", state.oscillator2.frequency.toString());
  params.set("osc2_range", state.oscillator2.range);
  params.set("osc2_enabled", state.oscillator2.enabled.toString());
  params.set("osc2_volume", state.oscillator2.volume.toString());
  params.set("osc3_waveform", state.oscillator3.waveform);
  params.set("osc3_freq", state.oscillator3.frequency.toString());
  params.set("osc3_range", state.oscillator3.range);
  params.set("osc3_enabled", state.oscillator3.enabled.toString());
  params.set("osc3_volume", state.oscillator3.volume.toString());

  // Save mixer settings
  params.set("mix_noise_enabled", state.mixer.noise.enabled.toString());
  params.set("mix_noise_vol", state.mixer.noise.volume.toString());
  params.set("mix_noise_type", state.mixer.noise.noiseType);
  params.set("mix_ext_vol", state.mixer.external.volume.toString());

  // Save filter settings
  params.set("filter_type", state.filterType);
  params.set("filter_cutoff", state.filterCutoff.toString());
  params.set("filter_emphasis", state.filterEmphasis.toString());
  params.set("filter_contour", state.filterContourAmount.toString());
  params.set("filter_attack", state.filterAttack.toString());
  params.set("filter_decay", state.filterDecay.toString());
  params.set("filter_sustain", state.filterSustain.toString());
  params.set("filter_mod_on", state.filterModulationOn.toString());

  // Save loudness envelope
  params.set("loudness_attack", state.loudnessAttack.toString());
  params.set("loudness_decay", state.loudnessDecay.toString());
  params.set("loudness_sustain", state.loudnessSustain.toString());

  // Save modulation settings
  params.set("lfo_waveform", state.lfoWaveform);
  params.set("lfo_rate", state.lfoRate.toString());
  params.set("mod_mix", state.modMix.toString());
  params.set("osc_mod_on", state.oscillatorModulationOn.toString());

  // Save other settings
  params.set("glide_on", state.glideOn.toString());
  params.set("glide_time", state.glideTime.toString());
  params.set("main_volume", state.mainVolume.toString());
  params.set("main_active", state.isMainActive.toString());
  params.set("keyboard_control1", state.keyboardControl1.toString());
  params.set("keyboard_control2", state.keyboardControl2.toString());
  params.set("osc3_control", state.osc3Control.toString());
  params.set("osc3_filter_eg", state.osc3FilterEgSwitch.toString());
  params.set("noise_lfo_switch", state.noiseLfoSwitch.toString());
  params.set("decay_switch", state.decaySwitchOn.toString());
  params.set("master_tune", state.masterTune.toString());
  params.set("pitch_wheel", state.pitchWheel.toString());
  params.set("mod_wheel", state.modWheel?.toString() || "50");
  params.set("tuner_on", state.tunerOn.toString());

  // Save aux output settings
  params.set("aux_enabled", state.auxOutput.enabled.toString());
  params.set("aux_volume", state.auxOutput.volume.toString());

  // Save effects settings
  params.set("effects_enabled", (state.effectsEnabled ?? true).toString());
  params.set("effects_volume", state.effectsVolume.toString());

  // Save delay settings
  params.set("delay_enabled", state.delay.enabled.toString());
  params.set("delay_mix", state.delay.mix.toString());
  params.set("delay_time", state.delay.time.toString());
  params.set("delay_feedback", state.delay.feedback.toString());

  // Save reverb settings
  params.set("reverb_enabled", state.reverb.enabled.toString());
  params.set("reverb_mix", state.reverb.mix.toString());
  params.set("reverb_tone", state.reverb.tone.toString());

  params.set("v", "1");
  return params.toString();
}


/**
 * Update the browser URL with the current synth state without page reload.
 * @param state - The persistent synth state to save to URL
 */
export function updateURLWithState(state: PersistentSynthState): void {
  const params = saveStateToURL(state);
  const newURL = `${window.location.pathname}?${params}`;
  window.history.replaceState({}, "", newURL);
}

/**
 * Copy the current synth state URL to the clipboard for sharing.
 * @param state - The persistent synth state to include in the URL
 * @returns Promise that resolves when URL is copied to clipboard
 */
export function copyURLToClipboard(state: PersistentSynthState): Promise<void> {
  const params = saveStateToURL(state);
  const url = `${window.location.origin}${window.location.pathname}?${params}`;

  // Check if clipboard API is supported
  if (!navigator.clipboard) {
    console.warn(
      "Clipboard API not supported, falling back to fallback method"
    );
    // Fallback for older browsers
    const textArea = document.createElement("textarea");
    textArea.value = url;
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand("copy");
    } catch (err) {
      console.error("Fallback copy failed:", err);
      throw err;
    }
    document.body.removeChild(textArea);
    return Promise.resolve();
  }

  return navigator.clipboard.writeText(url);
}
