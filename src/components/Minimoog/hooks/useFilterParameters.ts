import { useEffect } from "react";
import { useSynthStore } from "@/store/synthStore";
import { mapResonance } from "@/utils/core";

type FilterParametersProps = {
  audioContext: AudioContext | null;
  filterNode: AudioWorkletNode | BiquadFilterNode | null;
};

export function useFilterParameters({ audioContext, filterNode }: FilterParametersProps) {
  const { filterCutoff, filterEmphasis, filterContourAmount, keyboardControl1, keyboardControl2 } = useSynthStore();
  useEffect(() => {
    if (!audioContext || !(filterNode instanceof AudioWorkletNode)) return;
    filterNode.port.postMessage({ type: "parameter-update", parameter: "resonance", value: mapResonance(filterEmphasis) });
  }, [audioContext, filterNode, filterEmphasis]);
  useEffect(() => {
    if (!audioContext || !(filterNode instanceof AudioWorkletNode)) return;
    filterNode.port.postMessage({ filterControls: { cutoff: filterCutoff, contour: filterContourAmount, keyboardControl1, keyboardControl2 } });
  }, [audioContext, filterNode, filterCutoff, filterContourAmount, keyboardControl1, keyboardControl2]);
}
