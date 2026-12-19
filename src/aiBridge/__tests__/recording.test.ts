import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRecordingStore, resetRecordingStore } from "@/recorder/recordingStore";
import {
  abortAiTake,
  confirmSaved,
  handleRecordingRequest,
  isRecordingRequest,
  saveFailed,
} from "../recordingBridge";
import { sendWavBytes } from "../useAiBridge";

const { recorder } = vi.hoisted(() => ({
  recorder: {
    start: vi.fn(),
    begin: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
    confirmSaved: vi.fn(),
    saveFailed: vi.fn(),
  },
}));

vi.mock("@/recorder/recorder", () => ({ getRecorder: () => recorder }));

function stopResult(overrides: Record<string, unknown> = {}) {
  return {
    wav: new Uint8Array([1, 2, 3]),
    fileName: "minimoog_2026-01-02_03-04-05.wav",
    source: "ai" as const,
    requestId: 5,
    durationSeconds: 1,
    sampleRate: 48000 as const,
    channels: 2 as const,
    bitsPerSample: 24 as const,
    byteLength: 3,
    ...overrides,
  };
}

describe("recording bridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRecordingStore();
    useRecordingStore.setState({
      attached: true,
      status: "idle",
      source: "button",
    });
  });

  it("routes only the four recording message types", () => {
    expect(isRecordingRequest({ id: 1, type: "startRecording", options: { channels: 2, bitDepth: 24 } })).toBe(true);
    expect(isRecordingRequest({ id: 1, type: "stopRecording" })).toBe(true);
    expect(isRecordingRequest({ id: 1, type: "beginRecording" })).toBe(true);
    expect(isRecordingRequest({ id: 1, type: "recorderStatus" })).toBe(true);
    expect(isRecordingRequest({ id: 1, type: "getState" })).toBe(false);
    expect(isRecordingRequest({ id: 1, type: "noteOn", midi: 60 })).toBe(false);
  });

  it("starts the page recorder in AI mode", async () => {
    await expect(
      handleRecordingRequest({
        id: 3,
        type: "startRecording",
        options: { channels: 1, bitDepth: 16, deferCapture: true },
      })
    ).resolves.toEqual({
      result: {
        recording: true,
        channels: 1,
        bitDepth: 16,
        fileSampleRate: 48000,
      },
    });
    expect(recorder.start).toHaveBeenCalledWith({
      channels: 1,
      bitDepth: 16,
      source: "ai",
      deferCapture: true,
    });
  });

  it("begins a deferred take", async () => {
    await expect(
      handleRecordingRequest({ id: 4, type: "beginRecording" })
    ).resolves.toEqual({ result: { began: true } });
    expect(recorder.begin).toHaveBeenCalledTimes(1);
  });

  it("stops in AI mode and returns the WAV bytes and file details", async () => {
    recorder.stop.mockResolvedValue(stopResult());
    const reply = await handleRecordingRequest({ id: 5, type: "stopRecording" });

    expect(recorder.stop).toHaveBeenCalledWith({
      download: false,
      forAi: true,
      requestId: 5,
    });
    expect("wav" in reply && reply.wav).toEqual(new Uint8Array([1, 2, 3]));
    expect(reply.result).toMatchObject({
      fileName: "minimoog_2026-01-02_03-04-05.wav",
      byteLength: 3,
      durationSeconds: 1,
      sampleRate: 48000,
      channels: 2,
      bitsPerSample: 24,
    });
  });

  it("propagates a button-take refusal from the recorder", async () => {
    recorder.stop.mockRejectedValueOnce(
      new Error(
        "This recording was started from the Record button, so the AI cannot save it."
      )
    );
    await expect(
      handleRecordingRequest({ id: 9, type: "stopRecording" })
    ).rejects.toThrow("Record button");
    expect(recorder.stop).toHaveBeenCalledWith({
      download: false,
      forAi: true,
      requestId: 9,
    });
  });

  it("reports when there is nothing to stop", async () => {
    recorder.stop.mockResolvedValue(null);
    await expect(
      handleRecordingRequest({ id: 9, type: "stopRecording" })
    ).rejects.toThrow("Nothing is recording");
  });

  it("reports the recorder status and owner", async () => {
    useRecordingStore.setState({
      attached: true,
      status: "recording",
      source: "button",
    });
    await expect(
      handleRecordingRequest({ id: 6, type: "recorderStatus" })
    ).resolves.toEqual({
      result: { attached: true, status: "recording", owner: "button" },
    });

    useRecordingStore.setState({ status: "idle" });
    await expect(
      handleRecordingRequest({ id: 7, type: "recorderStatus" })
    ).resolves.toEqual({
      result: { attached: true, status: "idle", owner: null },
    });
  });

  it("aborts an AI take on link loss but never a button take", () => {
    useRecordingStore.setState({ source: "ai", status: "recording" });
    abortAiTake("AI link closed");
    expect(recorder.abort).toHaveBeenCalledWith("AI link closed");

    recorder.abort.mockClear();
    useRecordingStore.setState({ source: "button", status: "recording" });
    abortAiTake("AI link closed");
    expect(recorder.abort).not.toHaveBeenCalled();

    useRecordingStore.setState({ source: "ai", status: "finished" });
    abortAiTake("AI link closed");
    expect(recorder.abort).toHaveBeenCalledWith("AI link closed");
  });

  it("passes save notices to the matching recorder id", () => {
    confirmSaved(11);
    saveFailed(11, "disk full");
    expect(recorder.confirmSaved).toHaveBeenCalledWith(11);
    expect(recorder.saveFailed).toHaveBeenCalledWith(11, "disk full");
  });
});

class FakeWavSocket {
  bufferedAmount = 0;
  readyState = 1;
  sent: number[] = [];
  send = (data: Uint8Array) => {
    this.sent.push(data.byteLength);
  };
}

describe("sendWavBytes", () => {
  it("sends the WAV as raw 256 KiB frames", async () => {
    const socket = new FakeWavSocket();
    await sendWavBytes(socket, new Uint8Array(600 * 1024));
    expect(socket.sent).toEqual([262144, 262144, 90112]);
  });

  it("waits while the socket is above the 4 MiB high-water mark", async () => {
    const socket = new FakeWavSocket();
    socket.bufferedAmount = 5 * 1024 * 1024;
    const sending = sendWavBytes(socket, new Uint8Array(16));
    socket.bufferedAmount = 0;
    await sending;
    expect(socket.sent).toEqual([16]);
  });

  it("gives up when a backed-up socket never drains", async () => {
    vi.useFakeTimers();
    try {
      const socket = new FakeWavSocket();
      socket.bufferedAmount = 5 * 1024 * 1024;
      const sending = sendWavBytes(socket, new Uint8Array(16));
      const rejection = expect(sending).rejects.toThrow("too long");
      await vi.advanceTimersByTimeAsync(61_000);
      await rejection;
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails instead of waiting forever when the socket closes", async () => {
    const socket = new FakeWavSocket();
    socket.readyState = 3;
    await expect(sendWavBytes(socket, new Uint8Array(16))).rejects.toThrow(
      "link closed"
    );
    expect(socket.sent).toEqual([]);
  });

  it("stops sending when the link closes between frames", async () => {
    const socket = new FakeWavSocket();
    socket.send = (data: Uint8Array) => {
      socket.sent.push(data.byteLength);
      socket.readyState = 3;
    };
    await expect(sendWavBytes(socket, new Uint8Array(600 * 1024))).rejects.toThrow(
      "link closed"
    );
    expect(socket.sent).toEqual([262144]);
  });
});
