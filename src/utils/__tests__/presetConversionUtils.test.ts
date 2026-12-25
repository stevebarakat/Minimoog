import { describe, it, expect } from "vitest";
import {
  convertPresetToStoreFormat,
  convertStateToPresetFormat,
} from "../presetConversionUtils";
import { createMockSynthState } from "@/test/testHelpers";
import { Preset, presets } from "@/data/presets";
import { SYNTH_CONFIG } from "@/config/constants";
import {
  createVolumeRange,
  createNoiseVolumeRange,
  createExternalInputVolumeRange,
} from "@/store/types/synth";

describe("presetConversionUtils", () => {
  describe("convertPresetToStoreFormat", () => {
    it("should convert effects when preset has delay and reverb", () => {
      const preset: Preset = {
        id: "test-preset",
        name: "Test Preset",
        description: "Test preset with effects",
        category: "Test",
        controllers: {
          tune: 5,
          glideTime: 3,
          modMix: 4,
          osc3FilterEgSwitch: false,
          noiseLfoSwitch: false,
          oscillatorModulationOn: false,
          osc3Control: false,
          keyboardControl1: false,
          keyboardControl2: false,
        },
        filter: {
          filterCutoff: 2,
          filterEmphasis: 4,
          filterContourAmount: 6,
          filterAttack: 2,
          filterDecay: 5,
          filterSustain: 7,
          filterModulationOn: false,
        },
        loudness: {
          loudnessAttack: 1,
          loudnessDecay: 4,
          loudnessSustain: 6,
        },
        oscillators: {
          oscillator1: {
            waveform: "triangle",
            frequency: 0,
            range: "8",
            enabled: true,
            volume: createVolumeRange(8),
          },
          oscillator2: {
            waveform: "sawtooth",
            frequency: -7,
            range: "8",
            enabled: true,
            volume: createVolumeRange(6),
          },
          oscillator3: {
            waveform: "triangle",
            frequency: -12,
            range: "8",
            enabled: false,
            volume: createVolumeRange(0),
          },
          mixer: {
            noise: {
              enabled: false,
              volume: createNoiseVolumeRange(0),
              noiseType: "white",
            },
            external: {
              enabled: false,
              volume: createExternalInputVolumeRange(0),
            },
          },
        },
        sidePanel: {
          glideOn: true,
          decaySwitchOn: true,
          lfoRate: 2,
          lfoWaveform: "triangle",
          modWheel: 50,
        },
        mainVolume: 7,
        effects: {
          volume: 5,
          delay: {
            enabled: true,
            mix: 6,
            time: 4,
            feedback: 5,
          },
          reverb: {
            enabled: true,
            mix: 8,
            tone: 6,
          },
        },
      };

      const result = convertPresetToStoreFormat(preset);

      // Verify effects are converted
      expect(result.effectsVolume).toBe(5);

      expect(result.delay).toBeDefined();
      expect(result.delay?.enabled).toBe(true);
      expect(result.delay?.mix).toBe(6);
      expect(result.delay?.time).toBe(4);
      expect(result.delay?.feedback).toBe(5);

      expect(result.reverb).toBeDefined();
      expect(result.reverb?.enabled).toBe(true);
      expect(result.reverb?.mix).toBe(8);
      expect(result.reverb?.tone).toBe(6);
    });

    it("should handle presets without effects", () => {
      const preset: Preset = {
        id: "test-preset-no-effects",
        name: "Test Preset No Effects",
        description: "Test preset without effects",
        category: "Test",
        controllers: {
          tune: 5,
          glideTime: 3,
          modMix: 4,
          osc3FilterEgSwitch: false,
          noiseLfoSwitch: false,
          oscillatorModulationOn: false,
          osc3Control: false,
          keyboardControl1: false,
          keyboardControl2: false,
        },
        filter: {
          filterCutoff: 2,
          filterEmphasis: 4,
          filterContourAmount: 6,
          filterAttack: 2,
          filterDecay: 5,
          filterSustain: 7,
          filterModulationOn: false,
        },
        loudness: {
          loudnessAttack: 1,
          loudnessDecay: 4,
          loudnessSustain: 6,
        },
        oscillators: {
          oscillator1: {
            waveform: "triangle",
            frequency: 0,
            range: "8",
            enabled: true,
            volume: createVolumeRange(8),
          },
          oscillator2: {
            waveform: "sawtooth",
            frequency: -7,
            range: "8",
            enabled: true,
            volume: createVolumeRange(6),
          },
          oscillator3: {
            waveform: "triangle",
            frequency: -12,
            range: "8",
            enabled: false,
            volume: createVolumeRange(0),
          },
          mixer: {
            noise: {
              enabled: false,
              volume: createNoiseVolumeRange(0),
              noiseType: "white",
            },
            external: {
              enabled: false,
              volume: createExternalInputVolumeRange(0),
            },
          },
        },
        sidePanel: {
          glideOn: true,
          decaySwitchOn: true,
          lfoRate: 2,
          lfoWaveform: "triangle",
          modWheel: 50,
        },
        mainVolume: 7,
      };

      const result = convertPresetToStoreFormat(preset);

      // Verify effects are not present
      expect(result.effectsVolume).toBeUndefined();
      expect(result.delay).toBeUndefined();
      expect(result.reverb).toBeUndefined();
    });
  });
});

describe("convertStateToPresetFormat", () => {
  it.each([0, 3, 10])("preserves an effects volume of %i", (volume) => {
    const state = createMockSynthState({
      effectsVolume: createVolumeRange(volume),
    });

    const preset = convertStateToPresetFormat(state, "id", "name", "desc", "Custom");

    expect(preset.effects?.volume).toBe(volume);
  });

  it("round-trips an effects volume of 0 back to the store", () => {
    const state = createMockSynthState({
      effectsVolume: createVolumeRange(0),
    });

    const preset = convertStateToPresetFormat(state, "id", "name", "desc", "Custom");

    expect(convertPresetToStoreFormat(preset).effectsVolume).toBe(0);
  });
});

describe("convertPresetToStoreFormat effect defaults", () => {
  it("fills effect fields a preset leaves out with configured defaults", () => {
    const [base] = presets;
    const preset: Preset = {
      ...base,
      effects: { delay: { enabled: false }, reverb: { enabled: true } },
    };

    const result = convertPresetToStoreFormat(preset);

    expect(result.delay).toEqual({
      enabled: false,
      mix: SYNTH_CONFIG.DELAY.MIX.DEFAULT,
      time: SYNTH_CONFIG.DELAY.TIME.DEFAULT,
      feedback: SYNTH_CONFIG.DELAY.FEEDBACK.DEFAULT,
    });
    expect(result.reverb).toEqual({
      enabled: true,
      mix: SYNTH_CONFIG.REVERB.MIX.DEFAULT,
      tone: SYNTH_CONFIG.REVERB.TONE.DEFAULT,
    });
  });
});


describe("master effects output in presets", () => {
  it("round-trips bypass without changing the individual effects", () => {
    const state = createMockSynthState({ effectsEnabled: false });
    const preset = convertStateToPresetFormat(state, "bypass", "Bypass", "Master bypass", "Test");
    expect(preset.effects?.enabled).toBe(false);
    const loaded = convertPresetToStoreFormat(preset);
    expect(loaded.effectsEnabled).toBe(false);
    expect(loaded.delay?.enabled).toBe(state.delay.enabled);
    expect(loaded.reverb?.enabled).toBe(state.reverb.enabled);
  });

  it("defaults older presets to enabled master effects output", () => {
    expect(convertPresetToStoreFormat({ ...presets[0], effects: { delay: { enabled: true } } }).effectsEnabled).toBe(true);
  });
});
