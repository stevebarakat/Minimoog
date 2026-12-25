import { useRef, useCallback, useEffect, useMemo } from "react";
import { useSynthStore } from "@/store/synthStore";
import { calculateGradualModulation } from "@/utils/modulationUtils";
import { LinearAutomation } from "@/utils/linearAutomation";
import { MAX_MODULATION_CENTS, PITCH_TRANSITION } from "@/utils/frequencyUtils";

type Lane = { node: OscillatorNode; depth: LinearAutomation; sample: () => void; cleanup: () => void };

/** Graph-owned, independent modulation lanes. Only the connected gain owns
 * modulation depth; intrinsic oscillator detune belongs exclusively to bend. */
export function useModulationManager(audioContext: AudioContext | null) {
  const lanes = useRef(new Map<string, Lane>());
  const signal = useRef<((time: number) => number) | null>(null);
  const { oscillatorModulationOn, modWheel } = useSynthStore();
  const wheel = typeof modWheel === "number" && Number.isFinite(modWheel) ? Math.max(0, Math.min(100, modWheel)) : 0;
  const target = oscillatorModulationOn ? calculateGradualModulation(wheel, MAX_MODULATION_CENTS, 2) : 0;
  const targetRef = useRef(target);
  const lifetime = useMemo(() => ({ active: false, context: audioContext }), [audioContext]);

  useEffect(() => {
    const enabling = targetRef.current === 0 && target > 0;
    targetRef.current = target;
    if (!audioContext) return;
    for (const lane of lanes.current.values()) {
      // Replace a value held through silence while it is still inaudible. An
      // unfinished fade keeps its held value: replacing that would be a step.
      if (enabling && lane.depth.valueAt(audioContext.currentTime) === 0) lane.sample();
      lane.depth.hold(audioContext.currentTime);
      lane.depth.ramp(target, audioContext.currentTime + PITCH_TRANSITION);
    }
  }, [audioContext, target]);

  const setModSignalFunction = useCallback((fn: (time: number) => number) => { signal.current = fn; }, []);
  const cleanupAll = useCallback(() => { for (const lane of lanes.current.values()) lane.cleanup(); }, []);
  useEffect(() => {
    lifetime.active = true;
    return () => { lifetime.active = false; cleanupAll(); };
  }, [lifetime, cleanupAll]);

  const applyModulation = useCallback((node: OscillatorNode, id: string) => {
    if (!lifetime.active || !audioContext || node.context !== audioContext) return () => {};
    lanes.current.get(id)?.cleanup();
    const raw = audioContext.createConstantSource();
    let gain: GainNode | null = null, started = false, disposed = false;
    let interval: ReturnType<typeof setInterval> | undefined;
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      if (interval !== undefined) clearInterval(interval);
      try { if (started) raw.stop(); }
      finally {
        raw.disconnect(); gain?.disconnect();
        if (lanes.current.get(id)?.node === node) lanes.current.delete(id);
      }
    };
    try {
      gain = audioContext.createGain();
      // Native defaults are 1. Seed readable AND scheduled zeros before any
      // connection/start so an unrendered value cannot leak into detune.
      raw.offset.value = 0; gain.gain.value = 0;
      const depth = new LinearAutomation(gain.gain, audioContext.currentTime, 0);
      depth.ramp(targetRef.current, audioContext.currentTime + PITCH_TRANSITION);
      raw.connect(gain); gain.connect(node.detune); raw.start(); started = true;
      const sample = () => {
        if (disposed || !signal.current) return;
        const value = signal.current(audioContext.currentTime);
        raw.offset.setValueAtTime(Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0, audioContext.currentTime);
      };
      const lane = { node, depth, sample, cleanup };
      lanes.current.set(id, lane);
      // Preserve separate function calls/noise draws and the existing 16ms
      // sample-and-hold cadence. Depth edits never touch registration or phase.
      // The signal is stateful and shared with the filter, so a lane fading to
      // or resting at zero must not advance its noise or envelope.
      interval = setInterval(() => {
        if (audioContext.state === "running" && targetRef.current > 0) sample();
      }, 16);
      return cleanup;
    } catch (error) { cleanup(); throw error; }
  }, [audioContext, lifetime]);

  return { applyModulation, cleanupAll, isModulationActive: target > 0, setModSignalFunction };
}
