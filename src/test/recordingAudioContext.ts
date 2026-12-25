import { vi } from "vitest";
import { RecordingParam } from "./recordingAudioParam";

export { RecordingParam } from "./recordingAudioParam";
export type { Automation } from "./recordingAudioParam";

export function recordingAudioContext(options: { sampleRate?: number; publicationSample?: "first" | "last" } = {}) {
  // Reuse the suite's typed AudioContext and node mocks; instrument only the
  // voice-facing surface rather than replacing the global test environment.
  const context = new AudioContext();
  if (options.sampleRate !== undefined) {
    Object.defineProperty(context, "sampleRate", { value: options.sampleRate });
  }
  let time = 0;
  const quantumFrames = 128;
  let nextFrame = 0;
  let renderedTime: number | null = null;
  let publishedTime: number | null = null;
  Object.defineProperty(context, "currentTime", { get: () => time });
  const gains: GainNode[] = [];
  const oscillators: OscillatorNode[] = [];
  const edges = new Map<AudioNode, Set<AudioNode>>();
  const graphEvents: { kind: "create" | "connect" | "disconnect" | "start" | "stop"; node: AudioNode; target?: AudioNode; time: number }[] = [];
  const running = new Set<OscillatorNode>();
  const params = new Map<AudioParam, RecordingParam>();

  function renderUntil(deadline: number) {
    while ((nextFrame + quantumFrames) / context.sampleRate <= deadline) {
      renderedTime = nextFrame / context.sampleRate;
      // Chromium measurements expose the last processed sample. Also permit
      // first-sample publication to test freshness assumptions independently
      // of that browser's observed behavior.
      publishedTime = (nextFrame + (options.publicationSample === "first" ? 0 : quantumFrames - 1)) / context.sampleRate;
      for (const param of params.values()) param.publish(publishedTime);
      nextFrame += quantumFrames;
    }
  }

  function instrumentParam(node: GainNode | OscillatorNode, key: "gain" | "frequency" | "detune", initial: number) {
    const param = new RecordingParam(() => time, initial);
    // Only the fake/DOM boundary needs a cast. Unsupported APIs are absent,
    // so accidentally exercising a new scheduling method fails loudly.
    const audioParam = param as unknown as AudioParam;
    Object.defineProperty(node, key, { value: audioParam });
    params.set(audioParam, param);
  }
  function instrumentNode<T extends AudioNode>(node: T): T {
    edges.set(node, new Set());
    graphEvents.push({ kind: "create", node, time });
    vi.spyOn(node as AudioNode, "connect").mockImplementation((target: AudioNode | AudioParam) => {
      if (!edges.has(target as AudioNode) && target !== context.destination) {
        throw new Error("Recording voice graph expects an AudioNode destination");
      }
      edges.get(node)!.add(target as AudioNode);
      graphEvents.push({ kind: "connect", node, target: target as AudioNode, time });
      return target as AudioNode;
    });
    vi.spyOn(node as AudioNode, "disconnect").mockImplementation(() => {
      edges.get(node)!.clear();
      graphEvents.push({ kind: "disconnect", node, time });
    });
    return node;
  }
  const createGain = context.createGain.bind(context);
  vi.spyOn(context, "createGain").mockImplementation(() => {
    const node = instrumentNode(createGain());
    instrumentParam(node, "gain", 1);
    gains.push(node);
    return node;
  });
  const createOscillator = context.createOscillator.bind(context);
  vi.spyOn(context, "createOscillator").mockImplementation(() => {
    const node = instrumentNode(createOscillator());
    instrumentParam(node, "frequency", 440);
    instrumentParam(node, "detune", 0);
    let hasStarted = false;
    vi.spyOn(node, "start").mockImplementation(() => {
      if (hasStarted) {
        throw new DOMException("OscillatorNode can only be started once", "InvalidStateError");
      }
      hasStarted = true;
      running.add(node);
      graphEvents.push({ kind: "start", node, time });
    });
    vi.spyOn(node, "stop").mockImplementation(() => {
      running.delete(node);
      graphEvents.push({ kind: "stop", node, time });
    });
    oscillators.push(node);
    return node;
  });

  return {
    context, gains, oscillators, edges, graphEvents, running,
    quantumFrames,
    get renderedTime() { return renderedTime; },
    get publishedTime() { return publishedTime; },
    param: (param: AudioParam) => params.get(param)!,
    advance(ms: number) {
      // Keep the existing exact test timeline and timer ordering. Publish the
      // value slot only after complete 128-frame blocks, before due callbacks.
      // This is one deterministic interleaving, not an audio-thread simulator.
      const start = time;
      let audioMs = 0;
      if (context.state === "running") renderUntil(time);
      for (let elapsed = 0; elapsed < ms;) {
        const step = Math.min(1, ms - elapsed);
        if (context.state === "running") {
          audioMs += step;
          time = start + audioMs / 1000;
          renderUntil(time);
        }
        vi.advanceTimersByTime(step);
        elapsed += step;
      }
    },
  };
}
