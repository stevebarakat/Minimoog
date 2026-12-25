import { RecordingParam } from "./recordingAudioParam";

// A mono control-graph oracle, not an audio renderer. Only ConstantSource ->
// Gain -> AudioParam paths are evaluated. Intrinsic schedules stay separate.
export class RecordingControlSignals {
  readonly connections = new Map<AudioNode, Set<AudioNode | AudioParam>>();
  private parameters = new Map<AudioParam, RecordingParam>();
  private signals = new Map<AudioNode, (time: number, visiting: Set<object>) => number>();

  registerNode(node: AudioNode) { this.connections.set(node, new Set()); }
  registerParam(param: AudioParam, schedule: RecordingParam) { this.parameters.set(param, schedule); }
  constant(node: AudioNode, offset: AudioParam, active: (time: number) => boolean) {
    this.signals.set(node, (time, visiting) => active(time) ? this.parameter(offset, time, visiting) : 0);
  }
  gain(node: AudioNode, gain: AudioParam) {
    this.signals.set(node, (time, visiting) => this.inputs(node, time, visiting) * this.parameter(gain, time, visiting));
  }
  connect(node: AudioNode, target: AudioNode | AudioParam) {
    if (!this.connections.has(node) || (!this.connections.has(target as AudioNode) && !this.parameters.has(target as AudioParam))) {
      throw new Error("Unregistered control graph endpoint");
    }
    this.connections.get(node)!.add(target);
  }
  disconnect(node: AudioNode, target?: AudioNode | AudioParam) {
    const edges = this.connections.get(node);
    if (!edges) throw new Error("Unregistered control graph source");
    if (target === undefined) edges.clear();
    else if (!edges.delete(target)) throw new DOMException("No such connection", "InvalidAccessError");
  }
  intrinsic(param: AudioParam) {
    const schedule = this.parameters.get(param);
    if (!schedule) throw new Error("Unregistered AudioParam");
    return schedule;
  }
  computed(param: AudioParam, time: number) { return this.parameter(param, time, new Set()); }
  output(node: AudioNode, time: number) { return this.signal(node, time, new Set()); }
  private visit<T>(item: object, visiting: Set<object>, body: () => T): T {
    if (visiting.has(item)) throw new Error("Control feedback is unsupported");
    visiting.add(item);
    try { return body(); } finally { visiting.delete(item); }
  }
  private parameter(param: AudioParam, time: number, visiting: Set<object>): number {
    return this.visit(param, visiting, () => this.intrinsic(param).at(time) + this.inputs(param, time, visiting));
  }
  private inputs(target: AudioNode | AudioParam, time: number, visiting: Set<object>) {
    let value = 0;
    for (const [source, targets] of this.connections) if (targets.has(target)) value += this.signal(source, time, visiting);
    return value;
  }
  private signal(node: AudioNode, time: number, visiting: Set<object>): number {
    const evaluate = this.signals.get(node);
    if (!evaluate) throw new Error("Only mono ConstantSource/Gain control signals can be evaluated");
    return this.visit(node, visiting, () => evaluate(time, visiting));
  }
}
