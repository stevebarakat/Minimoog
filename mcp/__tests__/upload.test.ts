import { describe, expect, it } from "vitest";
import { createUploadCollector } from "../upload";

describe("upload collector", () => {
  it("collects frames for the expected id", () => {
    const collector = createUploadCollector();
    collector.expect(4);
    expect(collector.push(Buffer.from([1, 2]))).toBe(true);
    expect(collector.push(Buffer.from([3, 4]))).toBe(true);
    collector.close(4, 4);
    expect(collector.take()).toEqual({
      wav: Buffer.from([1, 2, 3, 4]),
      requestId: 4,
    });
  });

  it("ignores a frame that arrives with no expectation", () => {
    const collector = createUploadCollector();
    expect(collector.push(Buffer.from([1]))).toBe(false);
    expect(collector.take()).toBeNull();
  });

  it("ignores frames for a closed expectation", () => {
    const collector = createUploadCollector();
    collector.expect(1);
    collector.push(Buffer.from([1]));
    collector.close(1, 1);
    expect(collector.push(Buffer.from([2]))).toBe(false);
  });

  it("refuses an upload over the size limit", () => {
    const collector = createUploadCollector({ maxBytes: 4 });
    collector.expect(2);
    expect(collector.push(Buffer.from([1, 2, 3]))).toBe(true);
    expect(collector.push(Buffer.from([4, 5]))).toBe(false);
    collector.close(2, 5);
    expect(() => collector.take()).toThrow("larger than");
  });

  it("refuses a byte count that does not match", () => {
    const collector = createUploadCollector();
    collector.expect(3);
    collector.push(Buffer.from([1, 2]));
    collector.close(3, 99);
    expect(() => collector.take()).toThrow("99 bytes");
  });

  it("closes only the expected id", () => {
    const collector = createUploadCollector();
    collector.expect(5);
    collector.push(Buffer.from([1]));
    collector.close(6, 1);
    expect(() => collector.take()).toThrow("did not finish");
    collector.close(5, 1);
    expect(collector.take()!.requestId).toBe(5);
  });

  it("resets after a timeout or close", () => {
    const collector = createUploadCollector();
    collector.expect(1);
    collector.push(Buffer.from([1, 2]));
    collector.fail("timeout");
    expect(() => collector.take()).toThrow("timeout");
    collector.reset();
    expect(collector.take()).toBeNull();
  });

  it("reports a failure when the upload never finished", () => {
    const collector = createUploadCollector();
    collector.expect(1);
    collector.push(Buffer.from([1]));
    expect(() => collector.take()).toThrow("did not finish");
  });
});
