import { useEffect, useMemo } from "react";
import { useSynthStore } from "@/store/synthStore";
import { mapEnvelopeTime } from "@/utils/core";
import { LinearAutomation } from "@/utils/linearAutomation";

type LoudnessEnvelopeProps = {
  audioContext: AudioContext | null;
  loudnessEnvelopeGain: GainNode | null;
};

export function useLoudnessEnvelope({ audioContext, loudnessEnvelopeGain }: LoudnessEnvelopeProps) {
  const { decaySwitchOn, loudnessAttack, loudnessDecay, loudnessSustain } = useSynthStore();
  const attack = mapEnvelopeTime(loudnessAttack);
  const decay = mapEnvelopeTime(loudnessDecay);
  const sustain = loudnessSustain / 10;
  const automation = useMemo(() => audioContext && loudnessEnvelopeGain
    ? new LinearAutomation(loudnessEnvelopeGain.gain, audioContext.currentTime) : null,
  [audioContext, loudnessEnvelopeGain]);

  useEffect(() => () => {
    if (audioContext) automation?.reset(0, audioContext.currentTime);
  }, [audioContext, automation]);

  return useMemo(() => ({
    triggerAttack: () => {
      if (!audioContext || !automation) return;
      const now = audioContext.currentTime;
      // Retrigger from the effective scheduled value, including interrupted
      // attacks/releases. Never jump down to a fraction of the current level.
      automation.hold(now);
      automation.ramp(1, now + attack);
      automation.ramp(sustain, now + attack + decay);
    },
    triggerRelease: () => {
      if (!audioContext || !automation) return;
      const now = audioContext.currentTime;
      if (audioContext.state === "suspended") {
        automation.reset(0, now);
        return;
      }
      automation.hold(now);
      automation.ramp(0, now + 0.002 + (decaySwitchOn ? decay : Math.max(0.005, decay * 0.1)));
    },
  }), [audioContext, automation, attack, decay, sustain, decaySwitchOn]);
}
