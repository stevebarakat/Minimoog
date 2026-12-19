import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRecorder } from "../recorder";
import { resetRecordingStore, useRecordingStore } from "../recordingStore";

class FakeWorkletNode {
  static instances: FakeWorkletNode[] = [];
  static autoAck = true;
  static flushOnStop = false;
  static flushFrames = 2000;

  port = {
    postMessage: vi.fn((message: { type?: string }) => {
      if (message?.type !== "stop") return;
      if (FakeWorkletNode.flushOnStop) {
        const frames = FakeWorkletNode.flushFrames;
        const samples = tone(frames);
        queueMicrotask(() => {
          this.emit({
            type: "chunk",
            frames,
            channels: [Float32Array.from(samples)],
          });
          if (FakeWorkletNode.autoAck) this.emit({ type: "stopped" });
        });
      } else if (FakeWorkletNode.autoAck) {
        queueMicrotask(() => this.emit({ type: "stopped" }));
      }
    }),
    onmessage: null as ((event: { data: unknown }) => void) | null,
  };
  connect = vi.fn();
  disconnect = vi.fn();
  name: string;
  options: { processorOptions?: Record<string, unknown> };

  constructor(
    public context: AudioContext,
    name: string,
    options: { processorOptions?: Record<string, unknown> }
  ) {
    this.name = name;
    this.options = options;
    FakeWorkletNode.instances.push(this);
  }

  emit(data: unknown): void {
    this.port.onmessage?.({ data });
  }

  chunk(samples: number[], channelCount = 1): void {
    this.emit({
      type: "chunk",
      frames: samples.length,
      channels: Array.from({ length: channelCount }, () =>
        Float32Array.from(samples)
      ),
    });
  }
}

function makeContext(sampleRate = 48000) {
  return {
    state: "running",
    sampleRate,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    audioWorklet: { addModule: vi.fn().mockResolvedValue(undefined) },
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
  } as unknown as AudioContext;
}

function makeMaster() {
  return { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode;
}

function tone(frames: number, frequency = 440, rate = 48000): number[] {
  return Array.from({ length: frames }, (_, i) =>
    Math.sin((2 * Math.PI * frequency * i) / rate)
  );
}

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

vi.mock("../download", () => ({ downloadWav: vi.fn() }));
import { downloadWav } from "../download";

describe("recorder", () => {
  beforeEach(() => {
    FakeWorkletNode.instances = [];
    FakeWorkletNode.autoAck = true;
    FakeWorkletNode.flushOnStop = false;
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
    (downloadWav as unknown as ReturnType<typeof vi.fn>).mockClear();
    getRecorder().abort("test reset");
    getRecorder().detach();
    resetRecordingStore();
  });

  afterEach(() => {
    getRecorder().abort("test reset");
    getRecorder().detach();
    vi.unstubAllGlobals();
  });

  it("builds nothing when attached", () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    expect(getRecorder().isAttached).toBe(true);
    expect(getRecorder().status).toBe("idle");
    expect(ctx.audioWorklet.addModule).not.toHaveBeenCalled();
    expect(ctx.createGain).not.toHaveBeenCalled();
    expect(useRecordingStore.getState().attached).toBe(true);
  });

  it("refuses to start while the synth is off", async () => {
    const ctx = makeContext();
    (ctx as unknown as { state: string }).state = "suspended";
    getRecorder().attach(ctx, makeMaster());
    await expect(getRecorder().start()).rejects.toThrow("Synth is off");
    expect(ctx.audioWorklet.addModule).not.toHaveBeenCalled();
  });

  it("connects masterGain -> node -> zero-gain sink -> destination", async () => {
    const ctx = makeContext();
    const master = makeMaster();
    getRecorder().attach(ctx, master);
    await getRecorder().start({ channels: 2, bitDepth: 24, source: "button" });

    const node = FakeWorkletNode.instances[0];
    const sink = (node.connect as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as { gain: { value: number }; connect: ReturnType<typeof vi.fn> };
    expect(ctx.audioWorklet.addModule).toHaveBeenCalledWith(
      "/audio/audio-processors/pcm-recorder-processor.js"
    );
    expect(master.connect).toHaveBeenCalledWith(node);
    expect(node.connect).toHaveBeenCalledWith(sink);
    expect(sink.connect).toHaveBeenCalledWith(ctx.destination);
    expect(sink.gain.value).toBe(0);
    expect(node.options.processorOptions).toEqual({
      channels: 2,
      maxFrames: 14_400_000,
      deferCapture: false,
    });
    expect(useRecordingStore.getState().status).toBe("recording");
  });

  it("returns a 48 kHz 24-bit WAV when stopped", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ channels: 2, bitDepth: 24, source: "ai" });
    FakeWorkletNode.instances[0].chunk(tone(24000), 2);

    const result = await getRecorder().stop();
    expect(result).not.toBeNull();
    expect(result!.sampleRate).toBe(48000);
    expect(result!.bitsPerSample).toBe(24);
    expect(result!.channels).toBe(2);
    expect(result!.wav.length).toBeGreaterThan(44);
    const view = new DataView(
      result!.wav.buffer,
      result!.wav.byteOffset,
      result!.wav.byteLength
    );
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);
    expect(useRecordingStore.getState().status).toBe("finished");
  });

  it("keeps the worklet's final flush when stop follows a short take", async () => {
    FakeWorkletNode.flushOnStop = true;
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });

    const result = await getRecorder().stop();
    expect(result).not.toBeNull();
    expect(result!.byteLength).toBeGreaterThan(44);
    expect(result!.durationSeconds).toBeGreaterThan(0.01);
  });

  it("refuses a second start while the first module load is in flight", async () => {
    const ctx = makeContext();
    let releaseLoad: (() => void) | null = null;
    (ctx.audioWorklet.addModule as ReturnType<typeof vi.fn>).mockReturnValue(
      new Promise<void>((resolve) => {
        releaseLoad = resolve;
      })
    );
    getRecorder().attach(ctx, makeMaster());
    const first = getRecorder().start();
    await vi.waitFor(() =>
      expect(ctx.audioWorklet.addModule).toHaveBeenCalled()
    );
    await expect(getRecorder().start()).rejects.toThrow("already in progress");
    releaseLoad!();
    await first;
    expect(FakeWorkletNode.instances).toHaveLength(1);
  });

  it("reports a capped silent take as an error", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "button" });
    FakeWorkletNode.instances[0].emit({ type: "cap", frames: 14_400_000 });

    await vi.waitFor(() =>
      expect(useRecordingStore.getState().status).toBe("error")
    );
    expect(useRecordingStore.getState().error).toContain("silent");
  });

  it("keeps a deferred take silent until begin", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({
      channels: 1,
      bitDepth: 24,
      source: "ai",
      deferCapture: true,
    });
    const node = FakeWorkletNode.instances[0];
    expect(useRecordingStore.getState().status).toBe("starting");
    node.chunk(tone(4800));
    expect(node.port.postMessage).not.toHaveBeenCalledWith({ type: "begin" });

    getRecorder().begin();
    expect(useRecordingStore.getState().status).toBe("recording");
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "begin" });
    node.chunk(tone(4800));

    const result = await getRecorder().stop();
    expect(result!.wav.length).toBeGreaterThan(44);
    expect(result!.channels).toBe(1);
  });

  it("reports a silent take instead of writing an empty WAV", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai", deferCapture: true });
    await expect(getRecorder().stop()).rejects.toThrow("silent");
    expect(useRecordingStore.getState().status).toBe("idle");
  });

  it("downloads once when the button take reaches the five-minute cap", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "button" });
    const node = FakeWorkletNode.instances[0];
    node.chunk(tone(4800));
    node.emit({ type: "cap", frames: 14_400_000 });

    await vi.waitFor(() =>
      expect(useRecordingStore.getState().status).toBe("idle")
    );
    expect(downloadWav).toHaveBeenCalledTimes(1);
    expect(
      (downloadWav as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]
        .fileName
    ).toMatch(/^minimoog_.*\.wav$/);
  });

  it("holds a capped AI take for stop_recording", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    const node = FakeWorkletNode.instances[0];
    node.chunk(tone(4800));
    node.emit({ type: "cap" });

    await vi.waitFor(() =>
      expect(useRecordingStore.getState().status).toBe("finished")
    );
    expect(downloadWav).not.toHaveBeenCalled();
    expect(useRecordingStore.getState().lastResult).not.toBeNull();
    const retried = await getRecorder().stop();
    expect(retried).not.toBeNull();
  });

  it("returns a held AI take to a retrying stop with the new request id", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    FakeWorkletNode.instances[0].chunk(tone(4800));
    const first = await getRecorder().stop({ requestId: 7 });
    expect(first!.requestId).toBe(7);

    const retried = await getRecorder().stop({ requestId: 8 });
    expect(retried!.requestId).toBe(8);
    expect(useRecordingStore.getState().lastRequestId).toBe(8);
  });

  it("refuses an AI stop for a take the button started", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "button" });
    await expect(getRecorder().stop({ forAi: true })).rejects.toThrow(
      "Record button"
    );
  });

  it("aborts an active take with the reason", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    const node = FakeWorkletNode.instances[0];
    node.chunk(tone(480));
    getRecorder().abort("AI link closed");
    expect(useRecordingStore.getState().status).toBe("error");
    expect(useRecordingStore.getState().error).toContain("AI link closed");
    expect(node.disconnect).toHaveBeenCalled();
  });

  it("falls back to the blocks it has when the stopped acknowledgement times out", async () => {
    FakeWorkletNode.autoAck = false;
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    FakeWorkletNode.instances[0].chunk(tone(4800));

    vi.useFakeTimers();
    try {
      const stopping = getRecorder().stop();
      await vi.advanceTimersByTimeAsync(1000);
      const result = await stopping;
      expect(result).not.toBeNull();
      expect(result!.byteLength).toBeGreaterThan(44);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports an empty take when the ack times out and no chunks arrived", async () => {
    FakeWorkletNode.autoAck = false;
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai", deferCapture: true });

    vi.useFakeTimers();
    try {
      const stopping = getRecorder().stop();
      const rejection = expect(stopping).rejects.toThrow("silent");
      await vi.advanceTimersByTimeAsync(1000);
      await rejection;
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the abort reason when a stop is waiting", async () => {
    FakeWorkletNode.autoAck = false;
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });

    const stopping = getRecorder().stop();
    getRecorder().abort("AI link closed");
    await expect(stopping).rejects.toThrow("AI link closed");
    expect(useRecordingStore.getState().status).toBe("error");
    expect(useRecordingStore.getState().error).toContain("AI link closed");
  });

  it("detaches without leaving a recording running", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start();
    const node = FakeWorkletNode.instances[0];
    getRecorder().detach();
    expect(getRecorder().isAttached).toBe(false);
    expect(useRecordingStore.getState().status).toBe("idle");
    expect(node.disconnect).toHaveBeenCalled();
  });

  it("gives each context its own worklet module", async () => {
    const first = makeContext();
    getRecorder().attach(first, makeMaster());
    await getRecorder().start();
    FakeWorkletNode.instances[0].chunk(tone(4800));
    await getRecorder().stop({ discard: true });
    getRecorder().detach();

    const second = makeContext();
    getRecorder().attach(second, makeMaster());
    await getRecorder().start();
    expect(first.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(second.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it("retries a failed worklet load on the same context", async () => {
    const ctx = makeContext();
    (ctx.audioWorklet.addModule as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error("load failed"))
      .mockResolvedValueOnce(undefined);
    getRecorder().attach(ctx, makeMaster());
    await expect(getRecorder().start()).rejects.toThrow("load failed");
    await getRecorder().start();
    expect(ctx.audioWorklet.addModule).toHaveBeenCalledTimes(2);
  });

  it("reports elapsed time from the capture start", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start();
    expect(getRecorder().getElapsedMs()).toBeGreaterThanOrEqual(0);
    expect(useRecordingStore.getState().startedAt).not.toBeNull();
    await sleep(2);
    expect(getRecorder().getElapsedMs()).toBeGreaterThan(0);
  });

  it("ignores a save notice that belongs to an old take", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    FakeWorkletNode.instances[0].chunk(tone(4800));
    await getRecorder().stop({ requestId: 7 });

    getRecorder().confirmSaved(8);
    expect(useRecordingStore.getState().lastResult).not.toBeNull();
    expect(useRecordingStore.getState().status).toBe("finished");

    getRecorder().saveFailed(8, "old error");
    expect(useRecordingStore.getState().error).toBeNull();

    getRecorder().confirmSaved(7);
    expect(useRecordingStore.getState().lastResult).toBeNull();
    expect(useRecordingStore.getState().status).toBe("idle");
  });

  it("keeps the take and reports the error when the server cannot save", async () => {
    const ctx = makeContext();
    getRecorder().attach(ctx, makeMaster());
    await getRecorder().start({ source: "ai" });
    FakeWorkletNode.instances[0].chunk(tone(4800));
    await getRecorder().stop({ requestId: 12 });

    getRecorder().saveFailed(12, "disk full");
    expect(useRecordingStore.getState().status).toBe("finished");
    expect(useRecordingStore.getState().error).toBe("disk full");
    expect(useRecordingStore.getState().lastResult).not.toBeNull();
  });
});
