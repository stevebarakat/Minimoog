import { vi } from "vitest";

export type Automation = {
  method: "set" | "linear" | "cancel" | "hold";
  value?: number;
  time: number;
};

// Deliberately limited to set/linear/cancel/hold automation used by the voice
// hooks. This evaluates control values, not samples, render quanta or DSP.
export class RecordingParam {
  readonly calls: Automation[] = [];
  private schedule: Automation[] = [];
  private initial: number;

  constructor(private now: () => number, initial: number) {
    this.initial = initial;
  }

  get value() { return this.at(this.now()); }
  set value(value: number) { this.initial = value; }

  at(time: number): number {
    let previous = { value: this.initial, time: 0 };
    for (const event of this.schedule) {
      if (event.time > time) {
        if (event.method === "linear") {
          return previous.value + (event.value! - previous.value) *
            (time - previous.time) / (event.time - previous.time);
        }
        break;
      }
      previous = { value: event.value!, time: event.time };
    }
    return previous.value;
  }

  setValueAtTime(value: number, time: number) {
    this.record({ method: "set", value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.record({ method: "linear", value, time });
    return this;
  }
  cancelScheduledValues(time: number) {
    this.calls.push({ method: "cancel", time });
    this.schedule = this.schedule.filter((event) => event.time < time);
    return this;
  }
  cancelAndHoldAtTime(time: number) {
    const value = this.at(time);
    const crossing = this.schedule.find((event) => event.time > time)?.method === "linear";
    this.calls.push({ method: "hold", time });
    this.schedule = this.schedule.filter((event) => event.time < time);
    if (crossing) this.schedule.push({ method: "linear", time, value });
    this.schedule.push({ method: "set", time, value });
    return this;
  }
  private record(event: Automation) {
    this.calls.push(event);
    this.schedule.push(event);
    this.schedule.sort((a, b) => a.time - b.time);
  }
}

export function recordingAudioContext() {
  // Reuse the suite's typed AudioContext and node mocks; instrument only the
  // voice-facing surface rather than replacing the global test environment.
  const context = new AudioContext();
  let time = 0;
  Object.defineProperty(context, "currentTime", { get: () => time });
  const gains: GainNode[] = [];
  const oscillators: OscillatorNode[] = [];
  const edges = new Map<AudioNode, Set<AudioNode>>();
  const graphEvents: { kind: "create" | "connect" | "disconnect" | "start" | "stop"; node: AudioNode; target?: AudioNode; time: number }[] = [];
  const running = new Set<OscillatorNode>();
  const params = new Map<AudioParam, RecordingParam>();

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
    param: (param: AudioParam) => params.get(param)!,
    advance(ms: number) {
      // Advance the audio clock with each wall-clock millisecond so release
      // callbacks observe their due time, rather than a frozen fake clock.
      const end = time + ms / 1000;
      for (let elapsed = 0; elapsed < ms; elapsed++) {
        time += 0.001;
        vi.advanceTimersByTime(1);
      }
      time = end;
    },
  };
}
