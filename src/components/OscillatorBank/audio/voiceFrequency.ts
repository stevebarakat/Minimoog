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
  constructor(param: AudioParam, private context: AudioContext, private range: () => number) {
    const now = context.currentTime;
    this.schedule = new LinearAutomation(param, now);
    this.note = { from: param.value / range(), to: param.value / range(), start: now, end: now };
    this.tuning = { from: 1, to: 1, start: now, end: now };
    this.rawFrom = this.rawTo = this.note.to;
    this.lastRange = range();
  }

  setNote(frequency: number, seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Note transition time must be finite and nonnegative");
    const now = this.context.currentTime;
    // Rebase from the actually scheduled output, not a getter or the ideal
    // product of two ramps (whose short linear bridge can differ in between).
    const current = this.schedule.hold(now);
    const from = current / (this.range() * valueAt(this.tuning, now));
    // A settled source retains its original note, including a saturated note.
    // Interrupted notes/range changes instead begin at the effective pitch.
    this.rawFrom = this.note.end <= now && this.lastRange === this.range() ? this.rawTo : from;
    this.rawTo = Number.isFinite(frequency) && frequency > 0 ? frequency : 440;
    this.lastRange = this.range();
    this.note = { from, to: this.boundedNote(this.rawTo, this.tuning.to), start: now, end: now + seconds };
    this.writeRemaining(now);
  }

  setTuning(ratio: number) {
    if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError("Tuning ratio must be finite and positive");
    if (ratio === this.tuning.to) return;
    const now = this.context.currentTime, current = this.schedule.hold(now);
    // Retune the bounded endpoints at their existing progress, not the raw
    // destination. Otherwise a saturated destination can pull a mid-glide edit
    // straight to the ceiling, or allow a held floor note to escape its guard.
    this.note = { ...this.note, from: this.boundedNote(this.rawFrom, ratio), to: this.boundedNote(this.rawTo, ratio) };
    const from = current / (this.range() * valueAt(this.note, now));
    this.tuning = { from, to: ratio, start: now, end: now + PITCH_TRANSITION };
    this.writeRemaining(now);
  }

  private boundedNote(note: number, ratio: number) {
    return clampBaseFrequency(note * ratio, this.range(), this.context.sampleRate) / ratio;
  }

  private writeRemaining(now: number) {
    // Splitting at BOTH deadlines handles tuning in the last millisecond of
    // a glide without delaying the note endpoint. After tuning, the original
    // linear-Hz trajectory continues with its new scale until its old deadline.
    const times = [...new Set([this.note.end, this.tuning.end])].filter(time => time > now).sort((a, b) => a - b);
    if (times.length === 0) times.push(now);
    for (const time of times) {
      const frequency = valueAt(this.note, time) * valueAt(this.tuning, time);
      this.schedule.ramp(clampBaseFrequency(frequency, this.range(), this.context.sampleRate) * this.range(), time);
    }
  }
}
