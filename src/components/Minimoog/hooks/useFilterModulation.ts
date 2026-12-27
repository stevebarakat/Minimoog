import { useRef, useEffect, useLayoutEffect } from "react";
import { useSynthStore } from "@/store/synthStore";

type FilterModulationProps = {
  audioContext: AudioContext | null;
  filterNode: AudioWorkletNode | null;
  getModSignal: (time: number) => number;
};

export function useFilterModulation({ audioContext, filterNode, getModSignal }: FilterModulationProps) {
  const signal = useRef(getModSignal);
  useLayoutEffect(() => { signal.current = getModSignal; }, [getModSignal]);
  const last = useRef<{ node: AudioWorkletNode; value: number } | null>(null);
  const { filterModulationOn, modWheel } = useSynthStore();
  useEffect(() => {
    if (!audioContext || !filterNode) return;
    filterNode.port.postMessage({ filterModulation: { enabled: filterModulationOn, signal: last.current?.node === filterNode ? last.current.value : 0, wheel: modWheel } });
  }, [audioContext, filterNode, filterModulationOn, modWheel]);

  useEffect(() => {
    if (!audioContext || !filterNode || !filterModulationOn) return;
    const interval = setInterval(() => {
      const state = useSynthStore.getState();
      const value = signal.current(audioContext.currentTime);
      last.current = { node: filterNode, value };
      filterNode.port.postMessage({ filterModulation: {
        enabled: state.filterModulationOn,
        signal: value,
        wheel: state.modWheel,
      } });
    }, 16);
    return () => clearInterval(interval);
  }, [audioContext, filterNode, filterModulationOn]);
}
