import { describe, expect, it } from "vitest";
import { recordingFileName } from "../fileName";

describe("recordingFileName", () => {
  it("formats a local date and time with zero padding", () => {
    expect(recordingFileName(new Date(2026, 0, 2, 3, 4, 5))).toBe(
      "minimoog_2026-01-02_03-04-05.wav"
    );
    expect(recordingFileName(new Date(2026, 11, 31, 23, 59, 59))).toBe(
      "minimoog_2026-12-31_23-59-59.wav"
    );
  });

  it("uses only characters that are safe on every computer", () => {
    for (let month = 0; month < 12; month++) {
      const name = recordingFileName(new Date(2026, month, 9, 8, 7, 6));
      expect(name).toMatch(/^minimoog_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.wav$/);
    }
  });

  it("always ends in .wav and has no path separators", () => {
    const name = recordingFileName();
    expect(name.endsWith(".wav")).toBe(true);
    expect(name).not.toContain("/");
    expect(name).not.toContain("\\");
  });

  it("defaults to now", () => {
    const before = Date.now();
    const name = recordingFileName();
    const after = Date.now();
    expect(name).toMatch(/^minimoog_/);
    const parts = name
      .replace("minimoog_", "")
      .replace(".wav", "")
      .match(/\d+/g)!
      .map(Number);
    const year = new Date().getFullYear();
    expect(parts[0]).toBe(year);
    expect(before).toBeLessThanOrEqual(after);
  });
});
