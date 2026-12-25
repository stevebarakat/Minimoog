import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordingAudioContext } from "./recordingAudioContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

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
