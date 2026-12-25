export type Automation = {
  method: "set" | "linear" | "cancel" | "hold";
  value?: number;
  time: number;
};

// A control-side schedule oracle and a distinct, render-published value slot.
// Only set/linear/cancel/hold are supported. No samples or DSP are rendered.
export class RecordingParam {
  readonly calls: Automation[] = [];
  private schedule: Automation[] = [];
  private currentValue: number;

  constructor(private now: () => number, private initial: number) {
    this.currentValue = initial;
  }

  get value() { return this.currentValue; }
  set value(value: number) {
    // The native setter updates the current-value slot synchronously AND
    // schedules a set at currentTime; it does not rewrite the initial value.
    this.setValueAtTime(value, this.now());
    this.currentValue = value;
  }

  /** Exact scheduled intrinsic value, independent of render publication. */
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
    if (this.schedule.length === 0) {
      this.schedule.push({ method: "set", value: this.currentValue, time: this.now() });
    }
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
    // Equal-time events keep call order, including two ramp endpoints. The
    // native comparison protects this ordering independently of the fake.
    this.schedule.push(event);
    this.schedule.sort((a, b) => a.time - b.time);
  }

  /** Called only by the fake rendering clock, never by an API getter/write. */
  publish(time: number) { this.currentValue = this.at(time); }
}
