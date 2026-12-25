import { useMasterVolume } from "./useMasterVolume";
import { useEffectsVolume } from "./useEffectsVolume";
import { useDelayParameters } from "./useDelayParameters";
import { useReverbParameters } from "./useReverbParameters";
import { useFilterParameters } from "./useFilterParameters";
import type { CustomDelayNode } from "@/types/audio";
type AudioNodeParametersProps = {
  audioContext: AudioContext | null;
  filterNode: AudioWorkletNode | BiquadFilterNode | null;
  delayNode: CustomDelayNode | DelayNode | null;
  reverbNode: ConvolverNode | null;
  reverbToneFilter: BiquadFilterNode | null;
  delayMixGain: GainNode | null;
  reverbMixGain: GainNode | null;
  dryGain: GainNode | null;
  effectsGain: GainNode | null;
  masterGain: GainNode | null;
  mixerNode: GainNode | null;
};

export function useAudioNodeParameters({
  audioContext,
  filterNode,
  delayNode,
  reverbNode,
  reverbToneFilter,
  delayMixGain,
  reverbMixGain,
  dryGain,
  effectsGain,
  masterGain,
  mixerNode,
}: AudioNodeParametersProps) {
  useMasterVolume({ audioContext, masterGain, mixerNode });
  useEffectsVolume({ audioContext, effectsGain });
  useDelayParameters({ audioContext, delayNode, delayMixGain });
  useReverbParameters({
    audioContext,
    reverbNode,
    reverbMixGain,
    dryGain,
    reverbToneFilter,
  });
  useFilterParameters({ audioContext, filterNode });
}
