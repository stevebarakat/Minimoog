import { useEffect, useRef, useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { getPooledNode, getPooledWorkletNode, releaseNode } from "@/utils";
import { AUDIO_ASSET_PATHS, audioAssetUrl } from "@/utils/audioAssets";
import {
  describeMicrophoneError,
  startMicrophoneRequest,
  stopStream,
  type MicrophoneConsumer,
  type MicrophoneErrorFeedback,
  type MicrophoneRequest,
} from "./microphone";

type InputGraph = {
  input: GainNode;
  output: AudioNode;
  meter: AudioWorkletNode | null;
};

async function createOverloadMeter(audioContext: AudioContext) {
  try {
    await audioContext.audioWorklet.addModule(
      audioAssetUrl(AUDIO_ASSET_PATHS.overloadMeter)
    );
    return getPooledWorkletNode(audioContext, "overload-meter-processor");
  } catch (error) {
    console.warn("External Input overload meter unavailable:", error);
    return null;
  }
}

async function createInputGraph(audioContext: AudioContext) {
  const meter = await createOverloadMeter(audioContext);
  const input = getPooledNode<GainNode>("gain", audioContext);
  if (meter) input.connect(meter);
  return { input, output: meter ?? input, meter };
}

function releaseInputGraph({ input, meter }: InputGraph) {
  if (meter) {
    meter.port.onmessage = null;
    releaseNode(meter);
  }
  releaseNode(input);
}

function disconnectFrom(node: AudioNode, destination: AudioNode) {
  try {
    node.disconnect(destination);
  } catch {
    // Already disconnected
  }
}

function toGain(volume: number) {
  const gain = volume / 10;
  return Number.isFinite(gain) ? gain : 0;
}

function useInputGraph(audioContext: AudioContext | null) {
  const [graph, setGraph] = useState<InputGraph | null>(null);

  useEffect(() => {
    if (!audioContext) return;
    let cancelled = false;
    let built: InputGraph | null = null;

    createInputGraph(audioContext).then((created) => {
      if (cancelled) {
        releaseInputGraph(created);
        return;
      }
      built = created;
      setGraph(created);
    });

    return () => {
      cancelled = true;
      if (built) releaseInputGraph(built);
      setGraph(null);
    };
  }, [audioContext]);

  return graph;
}

function useInputRouting(
  graph: InputGraph | null,
  audioContext: AudioContext | null,
  mixerNode?: AudioNode | null
) {
  useEffect(() => {
    if (!graph || !audioContext) return;
    const destination = mixerNode ?? audioContext.destination;
    graph.output.connect(destination);
    return () => disconnectFrom(graph.output, destination);
  }, [graph, mixerNode, audioContext]);
}

function useOverloadMeter(graph: InputGraph | null) {
  const [audioLevel, setAudioLevel] = useState(0);
  const [isOverloaded, setIsOverloaded] = useState(false);

  useEffect(() => {
    if (!graph?.meter) return;
    const { port } = graph.meter;
    port.onmessage = (event) => {
      if (event.data.overload !== undefined && !event.data.debug) {
        setIsOverloaded(event.data.overload);
      }
      if (event.data.level !== undefined) {
        setAudioLevel(event.data.level);
      }
    };
    return () => {
      port.onmessage = null;
    };
  }, [graph]);

  return { audioLevel, isOverloaded };
}

function useMicrophoneSession(
  enabled: boolean,
  graph: InputGraph | null,
  audioContext: AudioContext | null,
  onError?: (feedback: MicrophoneErrorFeedback) => void
) {
  const onErrorRef = useRef(onError);
  const pendingRef = useRef<MicrophoneRequest | null>(null);

  useEffect(() => {
    onErrorRef.current = onError;
  });

  useEffect(() => {
    if (!enabled || !graph || !audioContext) return;
    let stream: MediaStream | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    const report = (error: unknown) =>
      onErrorRef.current?.(describeMicrophoneError(error));

    const consumer: MicrophoneConsumer = {
      accept: (granted) => {
        try {
          source = audioContext.createMediaStreamSource(granted);
          source.connect(graph.input);
          stream = granted;
        } catch (error) {
          stopStream(granted);
          report(error);
        }
      },
      reject: report,
    };

    const request =
      pendingRef.current ??
      startMicrophoneRequest((settled) => {
        if (pendingRef.current === settled) pendingRef.current = null;
      });
    pendingRef.current = request;
    request.consumer = consumer;

    return () => {
      if (request.consumer === consumer) request.consumer = null;
      source?.disconnect();
      if (stream) stopStream(stream);
    };
  }, [enabled, graph, audioContext]);
}

function useInputVolume(
  graph: InputGraph | null,
  audioContext: AudioContext | null,
  volume: number
) {
  useEffect(() => {
    if (!graph || !audioContext) return;
    graph.input.gain.setValueAtTime(toGain(volume), audioContext.currentTime);
  }, [graph, volume, audioContext]);
}

export function useExternalInput(
  audioContext: AudioContext | null,
  mixerNode?: AudioNode | null,
  onMicrophoneError?: (feedback: MicrophoneErrorFeedback) => void
) {
  const { mixer } = useSynthStore();
  const { enabled, volume } = mixer.external;
  const graph = useInputGraph(audioContext);

  useInputRouting(graph, audioContext, mixerNode);
  useMicrophoneSession(enabled, graph, audioContext, onMicrophoneError);
  useInputVolume(graph, audioContext, volume);

  return useOverloadMeter(graph);
}
