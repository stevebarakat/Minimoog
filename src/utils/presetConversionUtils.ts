import { Preset } from "@/data/presets";
import { SynthState } from "@/store/types/synth";
import {
  createVolumeRange,
  createFilterCutoffRange,
  createFilterEmphasisRange,
  createFilterEnvelopeRange,
  createFilterContourRange,
  createLfoRateRange,
  createModMixRange,
  createMasterTuneRange,
  createGlideTimeRange,
  createModWheelRange,
} from "@/types/branded";
import { SYNTH_CONFIG } from "@/config/constants";

const { DELAY, REVERB } = SYNTH_CONFIG;

/**
 * Convert a preset format to the store state format
 * Transforms the external preset structure into the internal synth store format,
 * applying appropriate range validation and type conversion for each parameter.
 *
 * @param preset - The preset object containing all synthesizer parameters
 * @returns Partial SynthState object with converted and validated parameters
 *
 * @example
 * ```typescript
 * const preset = { controllers: { tune: 5 }, filter: { filterCutoff: 1000 } };
 * const storeState = convertPresetToStoreFormat(preset);
 * // Returns: { masterTune: 5, filterCutoff: 1000, ... }
 * ```
 */
export function convertPresetToStoreFormat(
  preset: Preset
): Partial<SynthState> {
  return {
    // Controllers
    masterTune: createMasterTuneRange(preset.controllers.tune),
    glideTime: createGlideTimeRange(preset.controllers.glideTime),
    modMix: createModMixRange(preset.controllers.modMix),
    osc3FilterEgSwitch: preset.controllers.osc3FilterEgSwitch,
    noiseLfoSwitch: preset.controllers.noiseLfoSwitch,
    oscillatorModulationOn: preset.controllers.oscillatorModulationOn,
    osc3Control: preset.controllers.osc3Control,
    keyboardControl1: preset.controllers.keyboardControl1,
    keyboardControl2: preset.controllers.keyboardControl2,

    // Filter
    filterCutoff: createFilterCutoffRange(preset.filter.filterCutoff),
    filterEmphasis: createFilterEmphasisRange(preset.filter.filterEmphasis),
    filterContourAmount: createFilterContourRange(
      preset.filter.filterContourAmount
    ),
    filterAttack: createFilterEnvelopeRange(preset.filter.filterAttack),
    filterDecay: createFilterEnvelopeRange(preset.filter.filterDecay),
    filterSustain: createFilterEnvelopeRange(preset.filter.filterSustain),
    filterModulationOn: preset.filter.filterModulationOn,

    // Loudness envelope
    loudnessAttack: createFilterEnvelopeRange(preset.loudness.loudnessAttack),
    loudnessDecay: createFilterEnvelopeRange(preset.loudness.loudnessDecay),
    loudnessSustain: createFilterEnvelopeRange(preset.loudness.loudnessSustain),

    // Side panel
    glideOn: preset.sidePanel.glideOn,
    decaySwitchOn: preset.sidePanel.decaySwitchOn,
    lfoRate: createLfoRateRange(preset.sidePanel.lfoRate),
    lfoWaveform: preset.sidePanel.lfoWaveform,
    modWheel: createModWheelRange(preset.sidePanel.modWheel),

    // Main volume
    mainVolume: createVolumeRange(preset.mainVolume),

    // Older presets have no independent master switch.
    effectsEnabled: preset.effects?.enabled ?? true,

    // Effects volume
    ...(preset.effects?.volume !== undefined && {
      effectsVolume: createVolumeRange(preset.effects.volume),
    }),

    // Effects
    ...(preset.effects?.delay && {
      delay: {
        enabled: preset.effects.delay.enabled,
        mix: createVolumeRange(preset.effects.delay.mix ?? DELAY.MIX.DEFAULT),
        time: createFilterEnvelopeRange(
          preset.effects.delay.time ?? DELAY.TIME.DEFAULT
        ),
        feedback: createVolumeRange(
          preset.effects.delay.feedback ?? DELAY.FEEDBACK.DEFAULT
        ),
      },
    }),
    ...(preset.effects?.reverb && {
      reverb: {
        enabled: preset.effects.reverb.enabled,
        mix: createVolumeRange(preset.effects.reverb.mix ?? REVERB.MIX.DEFAULT),
        tone: createFilterEnvelopeRange(
          preset.effects.reverb.tone ?? REVERB.TONE.DEFAULT
        ),
      },
    }),

    // Oscillators - these come from the oscillators property
    ...preset.oscillators,
  };
}

/**
 * Convert synth store state to preset format
 * Transforms the internal synth store state into the external preset format,
 * handling optional effects and providing default values for missing parameters.
 *
 * @param state - The current synth store state
 * @param id - Unique identifier for the preset
 * @param name - Human-readable name for the preset
 * @param description - Detailed description of the preset sound
 * @param category - Category classification for organizing presets
 * @returns Preset object with all synthesizer parameters in external format
 *
 * @example
 * ```typescript
 * const preset = convertStateToPresetFormat(
 *   synthState,
 *   "bass-001",
 *   "Deep Bass",
 *   "Warm analog bass with filter sweep",
 *   "Bass"
 * );
 * ```
 */
export function convertStateToPresetFormat(
  state: SynthState,
  id: string,
  name: string,
  description: string,
  category: string
): Preset {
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
