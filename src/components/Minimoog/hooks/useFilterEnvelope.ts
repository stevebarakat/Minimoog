import { useMemo, useEffect, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import {
  mapContourAmount,
  mapEnvelopeTime,
  calculateKeyboardControlledCutoff,
  noteToFrequency,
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
  useEffect(() => () => {
    pendingAttackRef.current = null;
  }, [audioContext]);

  const filterEnvelope = useMemo(() => {
    const offsetFor = (note: string | undefined) => calculateKeyboardControlOffset(note ?? activeKeys, keyboardControl1, keyboardControl2);
    return {
      triggerAttack: (note?: string) => {
        pendingAttackRef.current = null;
        if (!audioContext) {
          return;
        }

        if (!filterNode) {
          pendingAttackRef.current = { context: audioContext, note };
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
          const selected = note ?? (typeof activeKeys === "string" ? activeKeys : activeKeys?.note);
          const noteOctaves = selected ? Math.log2(noteToFrequency(selected) / noteToFrequency("C4")) : 0;
          if (filterContourAmount <= 0) {
            filterNode.port.postMessage({ noteTracking: { octaves: noteOctaves } });
            return;
          }
          filterNode.port.postMessage({
            noteOctaves,
            envelopeAttack: {
              startCutoff: baseCutoff,
              peakCutoff,
              attackTime,
              decayTime,
              sustainLevel,
            },
            ...(filterModulationOn ? { forModulation: true } : {}),
          });
        }
      },

      triggerRelease: (note?: string) => {
        pendingAttackRef.current = null;
        if (!audioContext || !filterNode) {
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
