import { useEffect, useState } from "react";
import { getPooledNode, releaseNode } from "@/utils/nodePoolingUtils";
import type { CustomDelayNode } from "@/types/audio";
import { AUDIO_ASSET_PATHS, audioAssetUrl, fetchAudioAsset } from "@/utils/audioAssets";

type EffectsNodes = {
  context: AudioContext;
  delayNode: CustomDelayNode | DelayNode | null;
  reverbNode: ConvolverNode | null;
  reverbToneFilter: BiquadFilterNode | null;
  delayMixGain: GainNode;
  reverbMixGain: GainNode;
  dryGain: GainNode;
  effectsGain: GainNode;
  delayError: string | null;
  reverbError: string | null;
};

export function useEffectsNodes(audioContext: AudioContext | null) {
  const [nodes, setNodes] = useState<EffectsNodes | null>(null);

  useEffect(() => {
    if (!audioContext) return;
    const ctx = audioContext;
    const controller = new AbortController();
    const owned: AudioNode[] = [];
    const own = <T extends AudioNode>(node: T): T => { owned.push(node); return node; };
    const gain = () => own(getPooledNode("gain", ctx) as GainNode);
    const current: EffectsNodes = {
      context: ctx,
      delayNode: null, reverbNode: null, reverbToneFilter: null,
      delayMixGain: gain(), reverbMixGain: gain(), dryGain: gain(), effectsGain: gain(),
      delayError: null, reverbError: null,
    };
    // Publish the dry/output path without waiting for any network requests.
    current.delayMixGain.gain.setValueAtTime(0, ctx.currentTime);
    current.reverbMixGain.gain.setValueAtTime(0, ctx.currentTime);
    current.dryGain.gain.setValueAtTime(1, ctx.currentTime);
    current.effectsGain.gain.setValueAtTime(0, ctx.currentTime);
    setNodes({ ...current });
    const publish = () => {
      if (!controller.signal.aborted) setNodes({ ...current });
    };

    const createDelay = async () => {
      try {
        await ctx.audioWorklet.addModule(audioAssetUrl(AUDIO_ASSET_PATHS.delay));
        if (controller.signal.aborted) return;
        const node = own(new AudioWorkletNode(ctx, "delay-processor", {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
          processorOptions: { delayTime: 0.25, feedback: 0.3, wetLevel: 0.5, dryLevel: 0.5, enabled: true },
        }) as CustomDelayNode);
        node.onprocessorerror = () => {
          if (controller.signal.aborted) return;
          current.delayMixGain.disconnect();
          node.disconnect();
          current.delayNode = null;
          current.delayError = "Delay stopped working. Reload the app to retry.";
          publish();
        };
        current.delayNode = node;
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Custom delay unavailable:", error);
        current.delayError = "Custom delay could not load. A basic delay is being used; reload the app to retry.";
        current.delayNode = own(getPooledNode("delay", ctx, { maxDelayTime: 2 }) as DelayNode);
      }
      if (controller.signal.aborted || !current.delayNode) return;
      current.delayMixGain.connect(current.delayNode);
      current.delayNode.connect(current.effectsGain);
      publish();
    };

    const createReverb = async () => {
      try {
        const bytes = await fetchAudioAsset(AUDIO_ASSET_PATHS.impulseResponse, undefined, controller.signal);
        if (controller.signal.aborted) return;
        const buffer = await ctx.decodeAudioData(bytes);
        if (controller.signal.aborted) return;
        const node = own(getPooledNode("convolver", ctx) as ConvolverNode);
        node.buffer = buffer;
        const tone = own(ctx.createBiquadFilter());
        tone.type = "highpass";
        tone.frequency.setValueAtTime(200, ctx.currentTime);
        tone.Q.setValueAtTime(1, ctx.currentTime);
        current.reverbMixGain.connect(node);
        node.connect(tone);
        tone.connect(current.effectsGain);
        current.reverbNode = node;
        current.reverbToneFilter = tone;
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Reverb unavailable:", error);
        current.reverbError = "Reverb could not load. Dry sound and delay remain available; reload the app to retry.";
      }
      publish();
    };

    // Each branch can finish or fail independently.
    void createDelay().catch((error) => {
      if (controller.signal.aborted) return;
      console.error("Delay unavailable:", error);
      current.delayError = "Delay could not load. Reload the app to retry.";
      publish();
    });
    void createReverb();
    return () => {
      controller.abort();
      for (const node of owned) {
        if (typeof AudioWorkletNode !== "undefined" && node instanceof AudioWorkletNode) node.onprocessorerror = null;
        node.disconnect();
        releaseNode(node);
      }
      setNodes((previous) => previous?.context === ctx ? null : previous);
    };
  }, [audioContext]);

  const current = nodes?.context === audioContext ? nodes : null;
  return {
    delayNode: current?.delayNode ?? null,
    reverbNode: current?.reverbNode ?? null,
    reverbToneFilter: current?.reverbToneFilter ?? null,
    delayMixGain: current?.delayMixGain ?? null,
    reverbMixGain: current?.reverbMixGain ?? null,
    dryGain: current?.dryGain ?? null,
    effectsGain: current?.effectsGain ?? null,
    effectsError: [current?.delayError, current?.reverbError].filter(Boolean).join(" ") || null,
  };
}
