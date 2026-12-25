import { useEffect, useState } from "react";
import { getPooledNode, releaseNode } from "@/utils/data";

type CoreNodes = {
  context: AudioContext;
  mixerNode: GainNode;
  masterGain: GainNode;
  loudnessEnvelopeGain: GainNode;
};

export function useCoreAudioNodes(audioContext: AudioContext | null) {
  const [nodes, setNodes] = useState<CoreNodes | null>(null);

  useEffect(() => {
    if (!audioContext) return;
    const mixerNode = getPooledNode("gain", audioContext) as GainNode;
    const masterGain = getPooledNode("gain", audioContext) as GainNode;
    const loudnessEnvelopeGain = getPooledNode("gain", audioContext) as GainNode;
    loudnessEnvelopeGain.gain.setValueAtTime(0, audioContext.currentTime);
    masterGain.gain.setValueAtTime(1, audioContext.currentTime);
    masterGain.connect(audioContext.destination);
    const current = { context: audioContext, mixerNode, masterGain, loudnessEnvelopeGain };
    setNodes(current);

    return () => {
      for (const node of [mixerNode, masterGain, loudnessEnvelopeGain]) {
        node.disconnect();
        releaseNode(node);
      }
      setNodes((previous) => previous === current ? null : previous);
    };
  }, [audioContext]);

  const current = nodes?.context === audioContext ? nodes : null;
  return {
    mixerNode: current?.mixerNode ?? null,
    masterGain: current?.masterGain ?? null,
    loudnessEnvelopeGain: current?.loudnessEnvelopeGain ?? null,
    isMixerReady: !!current,
  };
}
