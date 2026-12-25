import { useEffect } from "react";
import { useSynthStore } from "@/store/synthStore";

type EffectsVolumeProps = {
  audioContext: AudioContext | null;
  effectsGain: GainNode | null;
};

export function useEffectsVolume({
  audioContext,
  effectsGain,
}: EffectsVolumeProps) {
  const { effectsVolume, effectsEnabled = true } = useSynthStore();

  useEffect(() => {
    if (!effectsGain || !audioContext) return;

    const validVolume = isFinite(effectsVolume)
      ? Math.max(0, Math.min(10, effectsVolume))
      : 7;
    const gain = Math.pow(validVolume / 10, 2);
    const validGain = isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 0.49;

    try {
      effectsGain.gain.setValueAtTime(effectsEnabled ? validGain : 0, audioContext.currentTime);
    } catch (error) {
      console.error("Error setting effects volume:", error, {
        effectsVolume,
        validVolume,
        gain,
        validGain,
        isFinite: isFinite(validGain),
      });
    }
  }, [effectsEnabled, effectsVolume, audioContext, effectsGain]);
}
