import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type WorkletMessage = {
  type: string;
  frames?: number;
  channels?: Float32Array[];
};

type WorkletProcessorLike = {
  port: {
    postMessage: ReturnType<typeof vi.fn>;
    onmessage: ((event: { data: WorkletMessage }) => void) | null;
  };
  process: (inputs: Float32Array[][]) => boolean;
};

class FakeProcessorBase {
  port = {
    postMessage: vi.fn(),
    onmessage: null as ((event: { data: WorkletMessage }) => void) | null,
  };
}

const source = readFileSync(
  "public/audio/audio-processors/pcm-recorder-processor.js",
  "utf8"
);

function makeProcessor(options: {
  channels: 1 | 2;
  maxFrames: number;
  deferCapture: boolean;
}): WorkletProcessorLike {
  let registered: (new (opts: unknown) => WorkletProcessorLike) | null = null;
  const factory = new Function(
    "AudioWorkletProcessor",
    "registerProcessor",
    `${source}\nreturn PcmRecorderProcessor;`
  ) as (
    base: typeof FakeProcessorBase,
    register: (name: string, processor: unknown) => void
  ) => new (opts: unknown) => WorkletProcessorLike;

  const Built = factory(FakeProcessorBase, (_name, processor) => {
    registered = processor as new (opts: unknown) => WorkletProcessorLike;
  });
  const Constructor =
    registered ?? (Built as new (opts: unknown) => WorkletProcessorLike);
  return new Constructor({ processorOptions: options });
}

function messages(processor: WorkletProcessorLike): WorkletMessage[] {
  return processor.port.postMessage.mock.calls.map(
    (call: unknown[]) => call[0] as WorkletMessage
  );
}

function block(value: number, length = 128): Float32Array {
  return new Float32Array(length).fill(value);
}

describe("pcm-recorder-processor", () => {
  it("stops at maxFrames and posts exactly one cap", () => {
    const processor = makeProcessor({
      channels: 2,
      maxFrames: 256,
      deferCapture: false,
    });
    const frames = block(0.25);

    for (let i = 0; i < 2; i++) processor.process([[frames, frames]]);

    const posted = messages(processor);
    expect(posted.filter((message) => message.type === "chunk")).toHaveLength(1);
    expect(posted.find((message) => message.type === "cap")).toEqual({
      type: "cap",
      frames: 256,
    });
    expect(processor.process([[frames, frames]])).toBe(true);
    expect(messages(processor).filter((message) => message.type === "chunk")).toHaveLength(1);
    expect(messages(processor).filter((message) => message.type === "cap")).toHaveLength(1);
  });

  it("posts the final partial chunk before the stopped acknowledgement", () => {
    const processor = makeProcessor({
      channels: 2,
      maxFrames: 0,
      deferCapture: false,
    });
    const left = block(0.5);
    const right = block(-0.5);

    processor.process([[left, right]]);
    processor.port.onmessage?.({ data: { type: "stop" } });

    const posted = messages(processor);
    expect(posted.map((message) => message.type)).toEqual(["chunk", "stopped"]);
    const chunk = posted[0];
    expect(chunk.frames).toBe(128);
    expect(chunk.channels).toHaveLength(2);
    expect(chunk.channels![0][0]).toBeCloseTo(0.5, 6);
    expect(chunk.channels![1][0]).toBeCloseTo(-0.5, 6);
  });

  it("averages left and right for a mono take", () => {
    const processor = makeProcessor({
      channels: 1,
      maxFrames: 0,
      deferCapture: false,
    });
    processor.process([[block(1), block(0)]]);
    processor.port.onmessage?.({ data: { type: "stop" } });

    const chunk = messages(processor).find(
      (message) => message.type === "chunk"
    )!;
    expect(chunk.channels![0][0]).toBeCloseTo(0.5, 6);
  });

  it("counts maxFrames from begin in a deferred take", () => {
    const processor = makeProcessor({
      channels: 1,
      maxFrames: 128,
      deferCapture: true,
    });
    processor.process([[block(0.1)]]);
    expect(messages(processor)).toEqual([]);

    processor.port.onmessage?.({ data: { type: "begin" } });
    processor.process([[block(0.1)]]);

    const posted = messages(processor);
    expect(posted.find((message) => message.type === "cap")?.frames).toBe(128);
  });
});
