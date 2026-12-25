import { vi } from "vitest";
import { RecordingParam } from "./recordingAudioParam";
import { RecordingControlSignals } from "./recordingControlSignals";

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
  const controlSources: ConstantSourceNode[] = [];
  const runningControls = new Set<ConstantSourceNode>();
  const control = new RecordingControlSignals();
  control.registerNode(context.destination);
  const edges = new Map<AudioNode, Set<AudioNode>>();
  const graphEvents: { kind: "create" | "connect" | "disconnect" | "start" | "stop"; node: AudioNode; target?: AudioNode | AudioParam; time: number }[] = [];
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

  function instrumentParam(node: GainNode | OscillatorNode | ConstantSourceNode, key: "gain" | "frequency" | "detune" | "offset", initial: number) {
    const param = new RecordingParam(() => time, initial);
    // Only the fake/DOM boundary needs a cast. Unsupported APIs are absent,
    // so accidentally exercising a new scheduling method fails loudly.
    const audioParam = param as unknown as AudioParam;
    Object.defineProperty(node, key, { value: audioParam });
    params.set(audioParam, param);
    control.registerParam(audioParam, param);
  }
  function instrumentNode<T extends AudioNode>(node: T): T {
    edges.set(node, new Set());
    control.registerNode(node);
    graphEvents.push({ kind: "create", node, time });
    vi.spyOn(node as AudioNode, "connect").mockImplementation((target: AudioNode | AudioParam, output?: number, input?: number) => {
      if (output !== undefined || input !== undefined) throw new Error("Control port/channel overloads are unsupported");
      control.connect(node, target);
      if (edges.has(target as AudioNode) || target === context.destination) edges.get(node)!.add(target as AudioNode);
      graphEvents.push({ kind: "connect", node, target, time });
      return params.has(target as AudioParam) ? undefined as unknown as AudioNode : target as AudioNode;
    });
    vi.spyOn(node as AudioNode, "disconnect").mockImplementation((target?: AudioNode | AudioParam | number) => {
      if (typeof target === "number") throw new Error("Control port/channel overloads are unsupported");
      control.disconnect(node, target);
      if (target === undefined) edges.get(node)!.clear();
      else edges.get(node)!.delete(target as AudioNode);
      graphEvents.push({ kind: "disconnect", node, target, time });
    });
    return node;
  }
  const createGain = context.createGain.bind(context);
  vi.spyOn(context, "createGain").mockImplementation(() => {
    const node = instrumentNode(createGain());
    instrumentParam(node, "gain", 1);
    control.gain(node, node.gain);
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

  // This boundary stub deliberately exposes only the APIs the control lanes
  // use. Future source lifetimes, channels and scheduled onended are unsupported.
  Object.defineProperty(context, "createConstantSource", { configurable: true, value: vi.fn(() => {
    const node = instrumentNode({ context, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() } as unknown as ConstantSourceNode);
    instrumentParam(node, "offset", 1);
    let started: number | null = null, stopped = Infinity;
    const immediate = (when: number | undefined) => {
      if (when !== undefined && when !== 0 && when !== time) throw new Error("Future source lifetimes are unsupported");
    };
    vi.mocked(node.start).mockImplementation((when?: number) => {
      if (started !== null) throw new DOMException("ConstantSourceNode can only be started once", "InvalidStateError");
      immediate(when); started = time; runningControls.add(node);
      graphEvents.push({ kind: "start", node, time });
    });
    vi.mocked(node.stop).mockImplementation((when?: number) => {
      immediate(when);
      if (started === null) throw new DOMException("Source has not started", "InvalidStateError");
      stopped = time; runningControls.delete(node);
      graphEvents.push({ kind: "stop", node, time });
    });
    control.constant(node, node.offset, t => started !== null && t >= started && t < stopped);
    controlSources.push(node);
    return node;
  }) });

  return {
    context, gains, oscillators, edges, graphEvents, running, controlSources, runningControls,
    connections: control.connections,
    computed: (param: AudioParam, at = time) => control.computed(param, at),
    controlOutput: (node: AudioNode, at = time) => control.output(node, at),
    effectivePitch: (node: OscillatorNode, at = time) => control.computed(node.frequency, at) * 2 ** (control.computed(node.detune, at) / 1200),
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
