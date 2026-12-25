type Point = { time: number; value: number; ramp: boolean };

/** Own the linear schedule so browsers without cancelAndHoldAtTime can hold
 * the effective value, rather than AudioParam.value (which is not a schedule).
 * Only the owner of this AudioParam's intrinsic automation may use this class.
 */
export class LinearAutomation {
  private points: Point[];

  constructor(private param: AudioParam, time: number, value = param.value) {
    this.points = [{ time, value, ramp: false }];
  }

  valueAt(time: number) {
    let previous = this.points[0];
    for (const point of this.points.slice(1)) {
      if (point.time > time) {
        return point.ramp && time > previous.time
          ? previous.value + (point.value - previous.value) * (time - previous.time) / (point.time - previous.time)
          : previous.value;
      }
      previous = point;
    }
    return previous.value;
  }

  hold(time: number) {
    const value = this.valueAt(time);
    const crossingRamp = this.points.some((point, index) =>
      index > 0 && point.ramp && point.time > time && this.points[index - 1].time < time);
    if (typeof this.param.cancelAndHoldAtTime === "function") {
      this.param.cancelAndHoldAtTime(time);
    } else {
      this.param.cancelScheduledValues(time);
      // Retain the portion of an interrupted ramp before the hold point.
      if (crossingRamp) this.param.linearRampToValueAtTime(value, time);
    }
    this.param.setValueAtTime(value, time);
    this.points = [{ value, time, ramp: false }];
    return value;
  }

  ramp(value: number, time: number) {
    this.param.linearRampToValueAtTime(value, time);
    this.points.push({ value, time, ramp: true });
  }

  reset(value: number, time: number) {
    this.param.cancelScheduledValues(time);
    this.param.setValueAtTime(value, time);
    this.points = [{ value, time, ramp: false }];
  }
}
