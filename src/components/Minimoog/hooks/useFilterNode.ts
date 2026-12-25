import { useEffect, useState } from "react";
import { logger } from "@/utils/core";
import { useSynthStore } from "@/store/synthStore";
import { filterSingleton } from "@/utils/filterSingleton";

type FilterState = {
  context: AudioContext;
  mixer: GainNode;
  node: AudioWorkletNode | null;
  error: string | null;
};

export function useFilterNode(
  audioContext: AudioContext | null,
  mixerNode: GainNode | null,
  loudnessEnvelopeGain: GainNode | null
) {
  const [state, setState] = useState<FilterState | null>(null);
  const filterType = useSynthStore((value) => value.filterType);

  useEffect(() => {
    if (!audioContext || !mixerNode || !loudnessEnvelopeGain) return;
    let cancelled = false;
    let connected: AudioWorkletNode | null = null;
    const failed = (error: unknown) => {
      if (cancelled) return;
      logger.error("Filter unavailable:", error);
      mixerNode.disconnect();
      connected?.disconnect();
      connected = null;
      mixerNode.connect(loudnessEnvelopeGain);
      setState({ context: audioContext, mixer: mixerNode, node: null,
        error: "The filter is unavailable. Sound is playing without filtering; reload the app to retry." });
    };
    const unsubscribe = filterSingleton.subscribe((context, error) => {
      if (context === audioContext) failed(error);
    });
    // Allow dry sound while the filter is loading; the closed VCA still gates notes.
    mixerNode.connect(loudnessEnvelopeGain);
    setState({ context: audioContext, mixer: mixerNode, node: null, error: null });
    void filterSingleton.getFilter(audioContext).then((node) => {
      if (cancelled) return;
      mixerNode.disconnect();
      mixerNode.connect(node);
      node.connect(loudnessEnvelopeGain);
      connected = node;
      setState({ context: audioContext, mixer: mixerNode, node, error: null });
    }).catch(failed);

    return () => {
      cancelled = true;
      unsubscribe();
      mixerNode.disconnect();
      connected?.disconnect();
    };
  }, [audioContext, mixerNode, loudnessEnvelopeGain, filterType]);

  const current = state?.context === audioContext && state?.mixer === mixerNode ? state : null;
  return { filterNode: current?.node ?? null, filterError: current?.error ?? null };
}
