import { expect, it, vi } from "vitest";
import { isInstrumentPoweredOff, notifyInstrumentPowerOff, notifyInstrumentPowerOn, onInstrumentPowerOff } from "../audioPowerLifecycle";

it("retired cleanup cannot unregister a replacement graph's power callback", () => {
  const context = new AudioContext();
  const removeOld = onInstrumentPowerOff(context, vi.fn());
  removeOld();
  const current = vi.fn(), removeCurrent = onInstrumentPowerOff(context, current);
  removeOld();
  notifyInstrumentPowerOff(context);
  expect(current).toHaveBeenCalledOnce();
  removeCurrent();
  notifyInstrumentPowerOff(context);
  expect(current).toHaveBeenCalledOnce();
});

it("instrument power intent is scoped to its context, independent of context state", () => {
  const a = new AudioContext(), b = new AudioContext(), other = vi.fn();
  const remove = onInstrumentPowerOff(b, other);
  notifyInstrumentPowerOff(a);
  expect(isInstrumentPoweredOff(a)).toBe(true);
  expect(isInstrumentPoweredOff(b)).toBe(false);
  expect(other).not.toHaveBeenCalled();
  expect(a.state).toBe("running");
  notifyInstrumentPowerOn(a);
  expect(isInstrumentPoweredOff(a)).toBe(false);
  remove();
});
