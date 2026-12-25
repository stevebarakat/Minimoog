import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordingAudioContext } from "./recordingAudioContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe.each(["first", "last"] as const)("%s-sample publication", (publicationSample) => {
  it.each([44100, 48000, 96000])("publishes scheduled values only at render boundaries (%s Hz)", (sampleRate) => {
    const audio = recordingAudioContext({ sampleRate, publicationSample });
    const param = audio.context.createGain().gain;
    param.setValueAtTime(0, 0);
    expect(param.value).toBe(1);
    expect(audio.param(param).at(0)).toBe(0);
    audio.advance(0);
    expect(param.value).toBe(1);
    audio.advance(Math.ceil(audio.quantumFrames / sampleRate * 1000));
    expect(param.value).toBe(0);
    param.setValueAtTime(0.5, audio.context.currentTime);
    audio.advance(0);
    expect(param.value).toBe(0);
    expect(audio.param(param).at(audio.context.currentTime)).toBe(0.5);
    audio.advance(2 * Math.ceil(audio.quantumFrames / sampleRate * 1000));
    expect(param.value).toBe(0.5);
  });

  it.each([44100, 48000, 96000])("keeps the getter at the published ramp value (%s Hz)", (sampleRate) => {
    const audio = recordingAudioContext({ sampleRate, publicationSample });
    const param = audio.context.createGain().gain;
    param.setValueAtTime(0, 0);
    param.linearRampToValueAtTime(1, 1);
    audio.advance(10);
    const completed = Math.floor(0.01 * sampleRate / audio.quantumFrames);
    const quantumStart = (completed - 1) * audio.quantumFrames / sampleRate;
    const published = ((completed - 1) * audio.quantumFrames + (publicationSample === "first" ? 0 : audio.quantumFrames - 1)) / sampleRate;
    expect(audio.renderedTime).toBe(quantumStart);
    expect(audio.publishedTime).toBe(published);
    expect(param.value).toBe(published);
    expect(audio.param(param).at(audio.context.currentTime)).toBe(0.01);
    expect(param.value).toBe(published); // Reading the oracle cannot publish.
    param.cancelScheduledValues(0.005);
    expect(param.value).toBe(published); // Cancellation cannot publish either.
    audio.advance(Math.ceil(audio.quantumFrames / sampleRate * 1000));
    expect(param.value).toBe(0);
  });
});

it("a direct value assignment records a set at now and retains the future ramp endpoint", () => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  const unautomated = audio.context.createGain().gain;
  param.setValueAtTime(0, 0);
  param.linearRampToValueAtTime(1, 1);
  audio.advance(500);
  unautomated.value = 0.25;
  expect(audio.param(unautomated).at(0.25)).toBe(1);
  expect(audio.param(unautomated).at(0.5)).toBe(0.25);
  param.value = 0.25;
  expect(param.value).toBe(0.25);
  expect(audio.param(param).calls[audio.param(param).calls.length - 1]).toEqual({ method: "set", value: 0.25, time: 0.5 });
  expect(audio.param(param).at(0.25)).toBe(0);
  expect(audio.param(param).at(0.5)).toBe(0.25);
  expect(audio.param(param).at(0.75)).toBe(0.625);
  expect(audio.param(param).at(1)).toBe(1);
});

it("anchors a first ramp at call time and preserves equal-time event order", () => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  audio.advance(500);
  param.linearRampToValueAtTime(0, 1);
  expect(audio.param(param).at(0.25)).toBe(1);
  expect(audio.param(param).at(0.75)).toBe(0.5);
  param.setValueAtTime(0.25, 0.5);
  param.setValueAtTime(0.5, 0.5);
  expect(audio.param(param).at(0.5)).toBe(0.5);
  expect(audio.param(param).at(0.75)).toBe(0.25);
  param.linearRampToValueAtTime(1, 1);
  expect(audio.param(param).at(0.75)).toBe(0.25);
  expect(audio.param(param).at(1)).toBe(1);
});

it("holds the scheduled value instead of the stale getter without publishing eagerly", () => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  param.setValueAtTime(0, 0);
  param.linearRampToValueAtTime(1, 1);
  audio.advance(10);
  const observed = param.value;
  param.cancelAndHoldAtTime(audio.context.currentTime);
  expect(param.value).toBe(observed);
  expect(audio.param(param).at(0.01)).toBe(0.01);
  expect(audio.param(param).at(1)).toBe(0.01);
  audio.advance(2 * Math.ceil(audio.quantumFrames / audio.context.sampleRate * 1000));
  expect(param.value).toBe(0.01);
});

it("freezes audio progress and publication while wall timers continue during suspension", () => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  param.setValueAtTime(0, 0);
  param.linearRampToValueAtTime(1, 1);
  audio.advance(10);
  const observed = param.value, published = audio.renderedTime;
  Object.defineProperty(audio.context, "state", { value: "suspended", configurable: true });
  const callback = vi.fn();
  setTimeout(callback, 10);
  param.cancelScheduledValues(audio.context.currentTime);
  param.setValueAtTime(0, audio.context.currentTime);
  audio.advance(1000);
  expect(callback).toHaveBeenCalledOnce();
  expect(audio.context.currentTime).toBe(0.01);
  expect(audio.renderedTime).toBe(published);
  expect(param.value).toBe(observed);
  Object.defineProperty(audio.context, "state", { value: "running" });
  audio.advance(2 * Math.ceil(audio.quantumFrames / audio.context.sampleRate * 1000));
  expect(param.value).toBe(0);
});

it("evaluates linear ramps, cancellation, and exact zero endpoints", () => {
  const audio = recordingAudioContext();
  const node = audio.context.createGain();
  const param = audio.param(node.gain);
  node.gain.setValueAtTime(1, 0);
  node.gain.linearRampToValueAtTime(0, 1);
  expect(param.at(0.5)).toBe(0.5);
  expect(param.at(1)).toBe(0);
  expect(param.at(2)).toBe(0);
  node.gain.cancelScheduledValues(0.5);
  expect(param.at(1)).toBe(1);
  expect(param.calls).toEqual([
    { method: "set", value: 1, time: 0 },
    { method: "linear", value: 0, time: 1 },
    { method: "cancel", time: 0.5 },
  ]);
});

it("records node lifetime and removes disconnected graph edges", () => {
  const audio = recordingAudioContext();
  const gain = audio.context.createGain();
  const osc = audio.context.createOscillator();
  osc.connect(gain);
  osc.start();
  expect(audio.running.has(osc)).toBe(true);
  expect(audio.edges.get(osc)).toEqual(new Set([gain]));
  audio.advance(1);
  osc.stop();
  osc.disconnect();
  expect(audio.running.size).toBe(0);
  expect(audio.edges.get(osc)?.size).toBe(0);
  expect(audio.graphEvents.map(({ kind, time }) => [kind, time])).toEqual([
    ["create", 0], ["create", 0], ["connect", 0], ["start", 0],
    ["stop", 0.001], ["disconnect", 0.001],
  ]);
});

it("advances the audio clock before a due wall-clock callback runs", () => {
  const audio = recordingAudioContext();
  const callback = vi.fn(() => audio.context.currentTime);
  setTimeout(callback, 2);
  audio.advance(2);
  expect(callback).toHaveReturnedWith(0.002);
});

it.each([false, true])("rejects a second oscillator start (stopped: %s)", (stopped) => {
  const audio = recordingAudioContext();
  const osc = audio.context.createOscillator();
  osc.start();
  if (stopped) osc.stop();
  const events = [...audio.graphEvents];

  expect(() => osc.start()).toThrowError(
    expect.objectContaining({
      name: "InvalidStateError",
      message: "OscillatorNode can only be started once",
    })
  );
  expect(audio.graphEvents).toEqual(events);
  expect(audio.running.has(osc)).toBe(!stopped);

  // The single-use state belongs to each node, not to the context.
  const next = audio.context.createOscillator();
  expect(() => next.start()).not.toThrow();
  expect(audio.running.has(next)).toBe(true);
});

// Validation must precede all mutation, including the synchronous value slot.
it.each([NaN, Infinity, -Infinity, Number.MAX_VALUE])("rejects invalid parameter value %s atomically", (value) => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  const recorded = audio.param(param);
  for (const write of [() => { param.value = value; }, () => param.setValueAtTime(value, 0), () => param.linearRampToValueAtTime(value, 1)]) {
    expect(write).toThrow(TypeError);
    expect(recorded.calls).toEqual([]);
    expect(param.value).toBe(1);
    expect(recorded.at(1)).toBe(1);
  }
});
it.each([NaN, Infinity, -Infinity, -1])("rejects invalid parameter time %s atomically", (time) => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  for (const write of [() => param.setValueAtTime(0, time), () => param.linearRampToValueAtTime(0, time), () => param.cancelScheduledValues(time), () => param.cancelAndHoldAtTime(time)]) {
    expect(write).toThrow(RangeError);
    expect(audio.param(param).calls).toEqual([]);
    expect(param.value).toBe(1);
  }
});
