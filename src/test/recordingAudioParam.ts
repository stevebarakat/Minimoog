export type Automation = {
  method: "set" | "linear" | "cancel" | "hold";
  value?: number;
  time: number;
};

// A control-side schedule oracle and a distinct, render-published value slot.
// Only the app's chronological set/linear/cancel/hold patterns are supported.
// Out-of-order events, past-time clamping and edits after future holds are not
// modeled. Arithmetic is double precision; this is not a full WebIDL/DSP model.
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
    this.validate(value, time);
    this.record({ method: "set", value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.validate(value, time);
    if (this.schedule.length === 0) {
      this.schedule.push({ method: "set", value: this.currentValue, time: this.now() });
    }
    this.record({ method: "linear", value, time });
    return this;
  }
  cancelScheduledValues(time: number) {
    this.validate(0, time);
    this.calls.push({ method: "cancel", time });
    this.schedule = this.schedule.filter((event) => event.time < time);
    return this;
  }
  cancelAndHoldAtTime(time: number) {
    this.validate(0, time);
    const value = this.at(time);
    const crossing = this.schedule.find((event) => event.time > time)?.method === "linear";
    this.calls.push({ method: "hold", time });
    this.schedule = this.schedule.filter((event) => event.time < time);
    if (crossing) this.schedule.push({ method: "linear", time, value });
    this.schedule.push({ method: "set", time, value });
    return this;
  }
  private validate(value: number, time: number) {
    if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
      throw new TypeError("AudioParam value must be a finite float");
    }
    if (!Number.isFinite(time) || time < 0) {
      throw new RangeError("AudioParam time must be finite and nonnegative");
    }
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
