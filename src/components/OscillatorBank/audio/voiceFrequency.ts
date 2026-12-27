import { LinearAutomation } from "@/utils/linearAutomation";
import { clampBaseFrequency, PITCH_TRANSITION } from "@/utils/frequencyUtils";

type Segment = { from: number; to: number; start: number; end: number };
function valueAt(segment: Segment, time: number) {
  const progress = segment.end <= segment.start ? 1 : Math.max(0, Math.min(1, (time - segment.start) / (segment.end - segment.start)));
  return segment.from + (segment.to - segment.from) * progress;
}

/** Sole owner of native frequency automation. Note progress and tuning have
 * separate deadlines; short tuning bridges never restart the note's glide.
 * Only set/linear automation is emitted, including the hold compatibility path.
 */
export class VoiceFrequency {
  private schedule: LinearAutomation;
  private note: Segment;
  private tuning: Segment;
  private rawFrom: number;
  private rawTo: number;
  private lastRange: number;
  // Logical tracked output, including the linear bridges between note/tuning
  // deadlines. It keeps progressing when the one native output selects fixed Hz.
  private tracked: { time: number; value: number }[];
  private fixedHz: number | null = null;
  private rejoinEnd = 0;
  constructor(param: AudioParam, private context: AudioContext, private range: () => number) {
    const now = context.currentTime;
    this.schedule = new LinearAutomation(param, now);
    this.note = { from: param.value / range(), to: param.value / range(), start: now, end: now };
    this.tuning = { from: 1, to: 1, start: now, end: now };
    this.rawFrom = this.rawTo = this.note.to;
    this.lastRange = range();
    this.tracked = [{ time: now, value: param.value }];
  }

  setNote(frequency: number, seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Note transition time must be finite and nonnegative");
    const now = this.context.currentTime;
    // Rebase from the tracked linear schedule, not the audible fixed pitch,
    // a getter or the ideal product of two ramps between their deadlines.
    const current = this.trackedAt(now);
    const rangeChanged = this.lastRange !== this.range();
    const from = current / (this.range() * valueAt(this.tuning, now));
    // A settled source retains its original note, including a saturated note.
    // Interrupted notes/range changes instead begin at the effective pitch.
    this.rawFrom = this.note.end <= now && this.lastRange === this.range() ? this.rawTo : from;
    this.rawTo = Number.isFinite(frequency) && frequency > 0 ? frequency : 440;
    this.lastRange = this.range();
    this.note = { from, to: this.boundedNote(this.rawTo, this.tuning.to), start: now, end: now + seconds };
    this.composeTracked(now, current);
    // Notes still update the logical glide while off, without restarting an
    // audible mode/tuning bridge or writing the fixed output on every gate.
    if (this.fixedHz === null || rangeChanged) this.writeRemaining(now);
  }

  setTuning(ratio: number) {
    this.setControls(ratio, this.fixedHz);
  }

  // Publish tuning and pitch mode atomically: off-mode wide tuning must never
  // pass through the tracked semitone ratio or be applied twice.
  setControls(ratio: number, fixedHz: number | null) {
    if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError("Tuning ratio must be finite and positive");
    if (fixedHz !== null && (!Number.isFinite(fixedHz) || fixedHz <= 0)) throw new RangeError("Fixed reference must be finite and positive");
    if (ratio === this.tuning.to && fixedHz === this.fixedHz) return;
    const now = this.context.currentTime, current = this.trackedAt(now);
    if (ratio !== this.tuning.to) {
      // Retune the bounded endpoints at their existing progress, not the raw
      // destination. Otherwise a saturated destination can pull a mid-glide edit
      // straight to the ceiling, or allow a held floor note to escape its guard.
      this.note = { ...this.note, from: this.boundedNote(this.rawFrom, ratio), to: this.boundedNote(this.rawTo, ratio) };
      const from = current / (this.range() * valueAt(this.note, now));
      this.tuning = { from, to: ratio, start: now, end: now + PITCH_TRANSITION };
      this.composeTracked(now, current);
    }
    if (this.fixedHz !== null && fixedHz === null) this.rejoinEnd = now + PITCH_TRANSITION;
    if (fixedHz !== null) this.rejoinEnd = 0;
    this.fixedHz = fixedHz;
    this.writeRemaining(now);
  }

  private boundedNote(note: number, ratio: number) {
    return clampBaseFrequency(note * ratio, this.range(), this.context.sampleRate) / ratio;
  }

  private trackedAt(time: number) {
    let previous = this.tracked[0];
    for (const point of this.tracked.slice(1)) {
      if (point.time > time) return valueAt({ from: previous.value, to: point.value, start: previous.time, end: point.time }, time);
      previous = point;
    }
    return previous.value;
  }

  private composeTracked(now: number, current: number) {
    // Splitting at BOTH deadlines handles tuning in the last millisecond of
    // a glide without delaying the note endpoint. After tuning, the original
    // linear-Hz trajectory continues with its new scale until its old deadline.
    const times = [...new Set([this.note.end, this.tuning.end])].filter(time => time > now).sort((a, b) => a - b);
    if (times.length === 0) times.push(now);
    this.tracked = [{ time: now, value: current }];
    for (const time of times) {
      const frequency = valueAt(this.note, time) * valueAt(this.tuning, time);
      this.tracked.push({ time, value: clampBaseFrequency(frequency, this.range(), this.context.sampleRate) * this.range() });
    }
  }

  private writeRemaining(now: number) {
    this.schedule.hold(now);
    if (this.fixedHz !== null) {
      this.schedule.ramp(clampBaseFrequency(this.fixedHz, this.range(), this.context.sampleRate) * this.range(), now + PITCH_TRANSITION);
      return;
    }
    // A rejoin bridge ends at the first existing deadline if it is nearer than
    // 3 ms. Mode changes cannot postpone an almost-complete tracked glide.
    const future = this.tracked.filter(point => point.time > now);
    const bridgeEnd = this.rejoinEnd > now ? Math.min(this.rejoinEnd, future[0]?.time ?? Infinity) : now;
    if (bridgeEnd > now) this.schedule.ramp(this.trackedAt(bridgeEnd), bridgeEnd);
    for (const point of future.filter(point => point.time > bridgeEnd)) this.schedule.ramp(point.value, point.time);
    if (bridgeEnd === now && future.length === 0) this.schedule.ramp(this.trackedAt(now), now);
  }
}
