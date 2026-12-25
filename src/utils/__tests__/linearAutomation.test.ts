import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LinearAutomation } from "../linearAutomation";
import { recordingAudioContext } from "@/test/recordingAudioContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it.each([true, false])("preserves effective values and earlier ramps across interruptions (native hold %s)", (native) => {
  const audio = recordingAudioContext();
  const param = audio.context.createGain().gain;
  param.setValueAtTime(0, 0);
  if (!native) Object.defineProperty(param, "cancelAndHoldAtTime", { value: undefined });
  const schedule = new LinearAutomation(param, 0, 0);
  schedule.ramp(1, 1);
  schedule.ramp(0.5, 2);
  expect(schedule.hold(0.5)).toBe(0.5);
  expect(audio.param(param).at(0.25)).toBe(0.25);
  schedule.ramp(0, 1.5);
  expect(schedule.hold(1)).toBe(0.25);
  expect(audio.param(param).at(0.75)).toBe(0.375);
  schedule.ramp(1, 2);
  expect(audio.param(param).at(1)).toBe(0.25);
  expect(audio.param(param).at(1.5)).toBe(0.625);
  expect(audio.param(param).at(2)).toBe(1);
});
