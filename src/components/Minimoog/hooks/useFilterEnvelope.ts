import { useCallback, useMemo, useEffect, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import {
  mapContourAmount,
  mapEnvelopeTime,
  calculateKeyboardControlledCutoff,
} from "@/utils";
import { calculateKeyboardControlOffset } from "./useKeyboardControl";

type FilterEnvelopeProps = {
  audioContext: AudioContext | null;
  filterNode: AudioWorkletNode | BiquadFilterNode | null;
};

export function useFilterEnvelope({
  audioContext,
  filterNode,
}: FilterEnvelopeProps) {
  const {
    filterCutoff,
    filterContourAmount,
    filterAttack,
    filterDecay,
    filterSustain,
    activeKeys,
    keyboardControl1,
    keyboardControl2,
    filterModulationOn,
  } = useSynthStore();

  // The ownership gate supplies synchronous note events; React state is only
  // the fallback for callers that do not supply a note.

  // A queued note belongs to one context and is invalidated by its release.
  const pendingAttackRef = useRef<{ context: AudioContext; note?: string } | null>(null);
  const attackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelScheduledAttack = useCallback(() => {
    if (attackTimerRef.current !== null) {
      clearTimeout(attackTimerRef.current);
      attackTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    pendingAttackRef.current = null;
    cancelScheduledAttack();
  }, [audioContext, cancelScheduledAttack]);

  // Never send a delayed attack to a replaced processor or obsolete mode.
  useEffect(() => cancelScheduledAttack, [filterNode, filterModulationOn, cancelScheduledAttack]);

  const filterEnvelope = useMemo(() => {
    const offsetFor = (note: string | undefined) => calculateKeyboardControlOffset(note ?? activeKeys, keyboardControl1, keyboardControl2);
    return {
      triggerAttack: (note?: string) => {
        cancelScheduledAttack();
        pendingAttackRef.current = null;
        if (!audioContext) {
          return;
        }

        if (!filterNode) {
          pendingAttackRef.current = { context: audioContext, note };
          return;
        }

        // Only trigger envelope if contour amount is greater than 0
        if (filterContourAmount <= 0) {
          return;
        }

        // Apply keyboard control offset to the base cutoff
        // Use the single source of truth for keyboard-controlled cutoff calculation
        const baseCutoff = calculateKeyboardControlledCutoff(
          filterCutoff,
          offsetFor(note)
        );
        const envelopeAmount = mapContourAmount(filterContourAmount);

        // Simple envelope calculation with smoothing
        const peakCutoff = baseCutoff * (1 + envelopeAmount / 10);
        const attackTime = Math.max(0.005, mapEnvelopeTime(filterAttack)); // Minimum attack to avoid pops
        const decayTime = Math.max(0.02, mapEnvelopeTime(filterDecay)); // Minimum decay to smooth transitions
        // Smooth sustain level - never go to exactly 0 to avoid abrupt cutoff changes
        const sustainLevel = Math.max(0.01, filterSustain / 10); // Convert 0-10 to 0.01-1

        if (filterNode instanceof AudioWorkletNode) {
          if (filterModulationOn) {
            // When modulation is ON, send envelope data to the modulation system
            // Wait longer to ensure modulation system is fully ready
            attackTimerRef.current = setTimeout(() => {
              attackTimerRef.current = null;
              const message = {
                envelopeAttack: {
                  startCutoff: baseCutoff,
                  peakCutoff,
                  attackTime,
                  decayTime,
                  sustainLevel,
                },
                forModulation: true,
              };

              filterNode.port.postMessage(message);
            }, 200); // Longer delay to ensure modulation system is ready
          } else {
            // Normal envelope operation when modulation is OFF
            filterNode.port.postMessage({
              envelopeAttack: {
                startCutoff: baseCutoff,
                peakCutoff,
                attackTime,
                decayTime,
                sustainLevel,
              },
            });
          }
        }
      },

      triggerRelease: (note?: string) => {
        pendingAttackRef.current = null;
        cancelScheduledAttack();
        if (!audioContext || !filterNode) {
          return;
        }

        // Only trigger envelope if contour amount is greater than 0
        if (filterContourAmount <= 0) {
          return;
        }

        // Apply keyboard control offset to the base cutoff
        // Use the single source of truth for keyboard-controlled cutoff calculation
        const baseCutoff = calculateKeyboardControlledCutoff(
          filterCutoff,
          offsetFor(note)
        );
        const releaseTime = mapEnvelopeTime(filterDecay);

        if (filterNode instanceof AudioWorkletNode) {
          if (filterModulationOn) {
            // When modulation is ON, send envelope data to the modulation system
            filterNode.port.postMessage({
              envelopeRelease: {
                targetCutoff: baseCutoff,
                releaseTime,
              },
              forModulation: true,
            });
          } else {
            // Normal envelope operation when modulation is OFF
            filterNode.port.postMessage({
              envelopeRelease: {
                targetCutoff: baseCutoff,
                releaseTime,
              },
            });
          }
        }
      },
    };
  }, [
    cancelScheduledAttack,
    audioContext,
    filterNode,
    filterContourAmount,
    filterCutoff,
    filterAttack,
    filterDecay,
    filterSustain,
    activeKeys,
    keyboardControl1,
    keyboardControl2,
    filterModulationOn,
  ]);

  // Handle pending envelope triggers when filter node becomes available
  useEffect(() => {
    if (audioContext && filterNode && pendingAttackRef.current?.context === audioContext) {
      const note = pendingAttackRef.current.note;
      pendingAttackRef.current = null;
      filterEnvelope.triggerAttack(note);
    }
  }, [audioContext, filterNode, filterEnvelope]);

  return filterEnvelope;
}
