import { expect, it, vi } from "vitest";
import { ConfirmedDefect, defect, diagnose } from "./expectedDefect";
it("accepts only a designated behavioral mismatch", async () => {
  expect(await diagnose(() => defect(() => expect(1).toBe(2)))).toBeInstanceOf(ConfirmedDefect);
  expect(await diagnose(() => defect(() => expect(1).toBe(1)))).toBeNull();
});
it("rejects fixture errors and unmarked assertion failures", async () => {
  await expect(diagnose(() => { throw new TypeError("broken fixture"); })).rejects.toThrow("broken fixture");
  await expect(diagnose(() => expect(1).toBe(2))).rejects.toThrow();
  await expect(diagnose(() => defect(() => { throw new TypeError("not an assertion"); }))).rejects.toThrow("not an assertion");
});

it.each(["real", "fake"])("rejects a body that never settles under %s timers", async (timers) => {
  if (timers === "fake") vi.useFakeTimers();
  try {
    await expect(diagnose(() => new Promise(() => {}), 20)).rejects.toThrow("did not settle");
    await expect(diagnose(() => new Promise(() => {}), 20)).rejects.not.toBeInstanceOf(ConfirmedDefect);
  } finally { vi.useRealTimers(); }
});

it("does not classify thrown undefined as a known defect", async () => {
  await expect(diagnose(() => { throw undefined; })).rejects.toBeUndefined();
});
