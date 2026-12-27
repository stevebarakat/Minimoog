import { numberInRange, SETTING_RANGES } from "@/utils/settingsPrimitives";

// Branded types for type safety across the application
// These ensure type safety for numeric values with specific ranges

export type FrequencyRange = number & { readonly __brand: "FrequencyRange" };
export type VolumeRange = number & { readonly __brand: "VolumeRange" };
export type FilterCutoffRange = number & {
  readonly __brand: "FilterCutoffRange";
};
export type FilterEmphasisRange = number & {
  readonly __brand: "FilterEmphasisRange";
};
export type FilterContourRange = number & {
  readonly __brand: "FilterContourRange";
};
export type LfoRateRange = number & { readonly __brand: "LfoRateRange" };
export type ModMixRange = number & { readonly __brand: "ModMixRange" };
export type PitchWheelRange = number & { readonly __brand: "PitchWheelRange" };
export type ModWheelRange = number & { readonly __brand: "ModWheelRange" };
export type MasterTuneRange = number & { readonly __brand: "MasterTuneRange" };
export type FilterEnvelopeRange = number & {
  readonly __brand: "FilterEnvelopeRange";
};
export type GlideTimeRange = number & { readonly __brand: "GlideTimeRange" };
export type ExternalInputVolumeRange = number & {
  readonly __brand: "ExternalInputVolumeRange";
};
export type NoiseVolumeRange = number & {
  readonly __brand: "NoiseVolumeRange";
};
export type OctaveRange = number & { readonly __brand: "OctaveRange" };

// Utility functions to safely create branded types
export const createFrequencyRange = (value: number): FrequencyRange => {
  if (!numberInRange(value, SETTING_RANGES.frequency))
    throw new Error(`Frequency must be between -12 and 12, got ${value}`);
  return value as FrequencyRange;
};

export const createVolumeRange = (value: number): VolumeRange => {
  if (!numberInRange(value, SETTING_RANGES.volume))
    throw new Error(`Volume must be between 0 and 10, got ${value}`);
  return value as VolumeRange;
};

export const createFilterCutoffRange = (value: number): FilterCutoffRange => {
  if (!numberInRange(value, SETTING_RANGES.filterCutoff))
    throw new Error(`Filter cutoff must be between -5 and 5, got ${value}`);
  return value as FilterCutoffRange;
};

export const createFilterEmphasisRange = (
  value: number
): FilterEmphasisRange => {
  if (!numberInRange(value, SETTING_RANGES.filterEmphasis))
    throw new Error(`Filter emphasis must be between 0 and 10, got ${value}`);
  return value as FilterEmphasisRange;
};

export const createPitchWheelRange = (value: number): PitchWheelRange => {
  if (!numberInRange(value, SETTING_RANGES.pitchWheel))
    throw new Error(`Pitch wheel must be between 0 and 100, got ${value}`);
  return value as PitchWheelRange;
};

export const createModWheelRange = (value: number): ModWheelRange => {
  if (!numberInRange(value, SETTING_RANGES.modWheel))
    throw new Error(`Mod wheel must be between 0 and 100, got ${value}`);
  return value as ModWheelRange;
};

export const createMasterTuneRange = (value: number): MasterTuneRange => {
  if (!numberInRange(value, SETTING_RANGES.masterTune))
    throw new Error(`Master tune must be between -12 and 12, got ${value}`);
  return value as MasterTuneRange;
};

export const createFilterContourRange = (value: number): FilterContourRange => {
  if (!numberInRange(value, SETTING_RANGES.filterContour))
    throw new Error(`Filter contour must be between 0 and 10, got ${value}`);
  return value as FilterContourRange;
};

export const createFilterEnvelopeRange = (
  value: number
): FilterEnvelopeRange => {
  if (!numberInRange(value, SETTING_RANGES.filterEnvelope))
    throw new Error(`Filter envelope must be between 0 and 10, got ${value}`);
  return value as FilterEnvelopeRange;
};

export const createLfoRateRange = (value: number): LfoRateRange => {
  if (!numberInRange(value, SETTING_RANGES.lfoRate))
    throw new Error(`LFO rate must be between 0 and 10, got ${value}`);
  return value as LfoRateRange;
};

export const createModMixRange = (value: number): ModMixRange => {
  if (!numberInRange(value, SETTING_RANGES.modMix))
    throw new Error(`Mod mix must be between 0 and 10, got ${value}`);
  return value as ModMixRange;
};

export const createGlideTimeRange = (value: number): GlideTimeRange => {
  if (!numberInRange(value, SETTING_RANGES.glideTime))
    throw new Error(`Glide time must be between 0 and 10, got ${value}`);
  return value as GlideTimeRange;
};

export const createExternalInputVolumeRange = (
  value: number
): ExternalInputVolumeRange => {
  if (!numberInRange(value, SETTING_RANGES.externalInputVolume))
    throw new Error(
      `External input volume must be between 0 and 10, got ${value}`
    );
  return value as ExternalInputVolumeRange;
};

export const createNoiseVolumeRange = (value: number): NoiseVolumeRange => {
  if (!numberInRange(value, SETTING_RANGES.noiseVolume))
    throw new Error(`Noise volume must be between 0 and 10, got ${value}`);
  return value as NoiseVolumeRange;
};

export const createOctaveRange = (value: number): OctaveRange => {
  if (!numberInRange(value, SETTING_RANGES.octave))
    throw new Error(`Octave range must be between 0 and 3, got ${value}`);
  return value as OctaveRange;
};
