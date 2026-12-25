import { useEffect, useMemo, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { mapEnvelopeTime } from "@/utils/core";
import { LinearAutomation } from "@/utils/linearAutomation";

import { isInstrumentPoweredOff, onInstrumentPowerOff } from "@/utils/audioPowerLifecycle";

type LoudnessEnvelopeProps = {
  audioContext: AudioContext | null;
  loudnessEnvelopeGain: GainNode | null;
};

export function useLoudnessEnvelope({ audioContext, loudnessEnvelopeGain }: LoudnessEnvelopeProps) {
  const { decaySwitchOn, loudnessAttack, loudnessDecay, loudnessSustain } = useSynthStore();
  const gateOpen = useRef(false);
  const attack = mapEnvelopeTime(loudnessAttack);
  const decay = mapEnvelopeTime(loudnessDecay);
  const sustain = loudnessSustain / 10;
  const automation = useMemo(() => audioContext && loudnessEnvelopeGain
    ? new LinearAutomation(loudnessEnvelopeGain.gain, audioContext.currentTime) : null,
  [audioContext, loudnessEnvelopeGain]);

  useEffect(() => {
    gateOpen.current = false;
    if (!audioContext || !automation) return;
    const unsubscribe = onInstrumentPowerOff(audioContext, () => {
      // Retire only a released envelope. A held gate and its input owners
      // survive power cycling; ordinary context suspension never calls this.
      if (!gateOpen.current) automation.reset(0, audioContext.currentTime);
    });
    return () => {
      unsubscribe();
      automation.reset(0, audioContext.currentTime);
    };
  }, [audioContext, automation]);

  return useMemo(() => ({
    silence: () => {
      gateOpen.current = false;
      if (audioContext && automation) automation.reset(0, audioContext.currentTime);
    },
    triggerAttack: () => {
      if (!audioContext || !automation) return;
      const now = audioContext.currentTime;
      gateOpen.current = true;
      // Retrigger from the effective scheduled value, including interrupted
      // attacks/releases. Never jump down to a fraction of the current level.
      automation.hold(now);
      automation.ramp(1, now + attack);
      automation.ramp(sustain, now + attack + decay);
    },
    triggerRelease: () => {
      if (!audioContext || !automation) return;
      const now = audioContext.currentTime;
      gateOpen.current = false;
      if (isInstrumentPoweredOff(audioContext) || audioContext.state === "suspended") {
        automation.reset(0, now);
        return;
      }
      automation.hold(now);
      automation.ramp(0, now + 0.002 + (decaySwitchOn ? decay : Math.max(0.005, decay * 0.1)));
    },
  }), [audioContext, automation, attack, decay, sustain, decaySwitchOn]);
}
