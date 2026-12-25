import { expect, it } from "vitest";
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

it("does not classify thrown undefined as a known defect", async () => {
  await expect(diagnose(() => { throw undefined; })).rejects.toBeUndefined();
});
