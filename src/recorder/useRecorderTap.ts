import { useEffect } from "react";
import { getRecorder } from "./recorder";

/**
 * Points the shared recorder at the synth's final mix. Mounting only stores the
 * two references; the worklet node, its module and the timer are all created by
 * the first Record.
 */
export function useRecorderTap(
  audioContext: AudioContext | null,
  masterGain: GainNode | null
): void {
  useEffect(() => {
    if (!audioContext || !masterGain) return;
    const recorder = getRecorder();
    recorder.attach(audioContext, masterGain);
    return () => recorder.detach();
  }, [audioContext, masterGain]);
}
