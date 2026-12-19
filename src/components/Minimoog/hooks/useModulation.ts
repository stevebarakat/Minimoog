import type { ModulationProps } from "@/types";
import { useFilterModulation } from "./useFilterModulation";
import { useModulationSources } from "./useModulationSources";

export function useModulation({ audioContext, filterNode }: ModulationProps) {
  const { getModulationSignal } = useModulationSources();

  useFilterModulation({
    audioContext,
    filterNode: filterNode as AudioWorkletNode | null,
    getModSignal: getModulationSignal,
  });

  return { getModulationSignal };
}
