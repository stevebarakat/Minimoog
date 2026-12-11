import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  BIT_DEPTH,
  CHANNELS,
  noteStepSchema,
  noteStepsSchema,
  playNotesRefusal,
  registerRecordingTools,
  RELEASE_MS,
  type RecordingBusy,
  type RecordingToolBridge,
} from "../recordingTools";
import type { PlayNotesPage } from "../recordingTools";

const { resolveTarget, writeRecording } = vi.hoisted(() => ({
  resolveTarget: vi.fn(),
  writeRecording: vi.fn(),
}));

vi.mock("../recordings", () => ({ resolveTarget, writeRecording }));

type ToolResult = {
  isError?: boolean;
  content: { type: "text"; text: string }[];
};

const saved = {
  path: "/tmp/recordings/take.wav",
  byteLength: 128,
  durationSeconds: 1,
  sampleRate: 48000,
  channels: 2,
  bitsPerSample: 24,
};

const wav = new Uint8Array([1, 2, 3, 4]);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeBridge() {
  return {
    start: vi.fn(),
    begin: vi.fn(),
    stop: vi.fn(),
    playSequence: vi.fn(),
    cancelSequence: vi.fn(),
    cancelPlayback: vi.fn(),
    recorderStatus: vi.fn(),
    isConnected: vi.fn(() => true),
    notifySaved: vi.fn(),
    notifySaveFailed: vi.fn(),
  } satisfies RecordingToolBridge;
}

function makeServer() {
  const handlers = new Map<
    string,
    (args: Record<string, unknown>) => Promise<ToolResult>
  >();
  const server = {
    registerTool: (
      name: string,
      _config: unknown,
      handler: (args: Record<string, unknown>) => Promise<ToolResult>
    ) => {
      handlers.set(name, handler);
    },
  };
  return { handlers, server: server as unknown as McpServer };
}

function body(result: ToolResult) {
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

describe("recording tools", () => {
  let bridge: ReturnType<typeof makeBridge>;
  let handlers: ReturnType<typeof makeServer>["handlers"];
  let tools: ReturnType<typeof registerRecordingTools>;

  beforeEach(() => {
    vi.clearAllMocks();
    resolveTarget.mockResolvedValue("/tmp/recordings/take.wav");
    writeRecording.mockResolvedValue(saved);
    bridge = makeBridge();
    bridge.recorderStatus.mockResolvedValue({
      attached: true,
      status: "recording",
      owner: "ai",
    });
    bridge.stop.mockResolvedValue({ wav, requestId: 11 });
    bridge.cancelSequence.mockResolvedValue(7);
    bridge.playSequence.mockResolvedValue({ played: 1, stopped: false });
    const made = makeServer();
    handlers = made.handlers;
    tools = registerRecordingTools(made.server, bridge, "/tmp/recordings");
  });

  it("validates the tool schemas", () => {
    expect(CHANNELS.parse(undefined)).toBe(2);
    expect(() => CHANNELS.parse(3)).toThrow();
    expect(BIT_DEPTH.parse(undefined)).toBe(24);
    expect(() => BIT_DEPTH.parse(12)).toThrow();
    expect(RELEASE_MS.parse(undefined)).toBe(3000);
    expect(() => RELEASE_MS.parse(-1)).toThrow();
    expect(() => RELEASE_MS.parse(20001)).toThrow();
    expect(() => noteStepSchema.parse({ note: "A4", ms: 0 })).toThrow();
    expect(() => noteStepsSchema.parse([])).toThrow();
  });

  it("registers the three tools", () => {
    expect([...handlers.keys()]).toEqual([
      "start_recording",
      "stop_recording",
      "record_notes",
    ]);
  });

  it("starts a take with the defaults and reports the exact target", async () => {
    const result = await handlers.get("start_recording")!({});
    expect(result.isError).toBeUndefined();
    expect(body(result)).toEqual({
      recording: true,
      target: "/tmp/recordings/take.wav",
      channels: 2,
      bitDepth: 24,
      fileSampleRate: 48000,
    });
    expect(bridge.start).toHaveBeenCalledWith({
      channels: 2,
      bitDepth: 24,
      deferCapture: false,
    });
    expect(tools.isBusy()).toMatchObject({ kind: "start", saving: false });
  });

  it("passes the requested channels, depth and output path", async () => {
    await handlers.get("start_recording")!({
      channels: 1,
      bitDepth: 16,
      outputPath: "/tmp/elsewhere/me.wav",
    });
    expect(resolveTarget).toHaveBeenCalledWith({
      outputPath: "/tmp/elsewhere/me.wav",
      defaultDir: "/tmp/recordings",
    });
    expect(bridge.start).toHaveBeenCalledWith({
      channels: 1,
      bitDepth: 16,
      deferCapture: false,
    });
  });

  it("refuses a second start while the first is still starting", async () => {
    const starting = deferred<unknown>();
    bridge.start.mockReturnValueOnce(starting.promise);
    const first = handlers.get("start_recording")!({});
    await vi.waitFor(() => expect(bridge.start).toHaveBeenCalledTimes(1));

    const second = await handlers.get("start_recording")!({});
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toMatch("already in progress");
    expect(bridge.start).toHaveBeenCalledTimes(1);

    starting.resolve(undefined);
    await expect(first).resolves.toBeDefined();
  });

  it("clears its own lock when the start fails", async () => {
    bridge.start.mockRejectedValueOnce(new Error("page gone"));
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "error",
      owner: "ai",
    });
    const failed = await handlers.get("start_recording")!({});
    expect(failed.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({ starting: false, kind: null });

    bridge.start.mockResolvedValueOnce(undefined);
    const retry = await handlers.get("start_recording")!({});
    expect(retry.isError).toBeUndefined();
  });

  it("refuses a start when the page drops during it", async () => {
    bridge.isConnected.mockReturnValue(false);
    const result = await handlers.get("start_recording")!({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch("disconnected");
    expect(tools.isBusy()).toMatchObject({ starting: false, kind: null });
  });

  it("stops, writes and notifies for a free take", async () => {
    await handlers.get("start_recording")!({});
    const result = await handlers.get("stop_recording")!({});
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({
      path: saved.path,
      bytes: saved.byteLength,
    });
    expect(writeRecording).toHaveBeenCalledWith(
      "/tmp/recordings/take.wav",
      wav
    );
    expect(bridge.notifySaved).toHaveBeenCalledWith(11, saved.path);
    expect(tools.isBusy()).toMatchObject({ starting: false, kind: null });
  });

  it("returns the path even when the save notice cannot reach the page", async () => {
    bridge.notifySaved.mockImplementation(() => {
      throw new Error("no page");
    });
    await handlers.get("start_recording")!({});
    const result = await handlers.get("stop_recording")!({});
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ path: saved.path });
  });

  it("refuses a stop while the first stop is still saving", async () => {
    await handlers.get("start_recording")!({});
    const stopping = deferred<{ wav: Uint8Array; requestId: number }>();
    bridge.stop.mockReturnValueOnce(stopping.promise);

    const first = handlers.get("stop_recording")!({});
    await vi.waitFor(() => expect(bridge.stop).toHaveBeenCalledTimes(1));
    const second = await handlers.get("stop_recording")!({});
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toMatch("already being saved");
    expect(writeRecording).not.toHaveBeenCalled();

    stopping.resolve({ wav, requestId: 11 });
    await expect(first).resolves.toBeDefined();
  });

  it("keeps a start take for a retry after a failed write", async () => {
    writeRecording
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValueOnce(saved);
    await handlers.get("start_recording")!({});

    const failed = await handlers.get("stop_recording")!({});
    expect(failed.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({
      kind: "start",
      saving: false,
      finished: false,
    });

    const retried = await handlers.get("stop_recording")!({});
    expect(retried.isError).toBeUndefined();
    expect(body(retried)).toMatchObject({ path: saved.path });
    expect(bridge.notifySaveFailed).toHaveBeenCalled();
  });

  it("abandons the take when the page produces no WAV", async () => {
    bridge.stop.mockRejectedValueOnce(
      new Error("The recording was silent, so there is nothing to save.")
    );
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "error",
      owner: "ai",
    });
    await handlers.get("start_recording")!({});
    const failed = await handlers.get("stop_recording")!({});
    expect(failed.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({ kind: null, starting: false });

    bridge.start.mockResolvedValueOnce(undefined);
    const retry = await handlers.get("start_recording")!({});
    expect(retry.isError).toBeUndefined();
  });

  it("does not clear a live take when the status probe fails", async () => {
    await handlers.get("start_recording")!({});
    bridge.recorderStatus.mockRejectedValueOnce(new Error("status timeout"));
    const second = await handlers.get("start_recording")!({});
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toMatch("Could not check");
    expect(tools.isBusy()).toMatchObject({ kind: "start" });

    const stopped = await handlers.get("stop_recording")!({});
    expect(stopped.isError).toBeUndefined();
  });

  it("adopts a free take whose start reply timed out", async () => {
    bridge.start.mockRejectedValueOnce(new Error("The page did not answer in time"));
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "recording",
      owner: "ai",
    });
    const started = await handlers.get("start_recording")!({});
    expect(started.isError).toBeUndefined();
    expect(body(started)).toMatchObject({
      recording: true,
      target: "/tmp/recordings/take.wav",
    });
    expect(tools.isBusy()).toMatchObject({ kind: "start" });

    const stopped = await handlers.get("stop_recording")!({});
    expect(stopped.isError).toBeUndefined();
    expect(body(stopped)).toMatchObject({ bytes: saved.byteLength });
  });

  it("carries on with a deferred take whose claim reply timed out", async () => {
    bridge.start.mockRejectedValueOnce(new Error("The page did not answer in time"));
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "starting",
      owner: "ai",
    });
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ path: saved.path, notesPlayed: 1 });
    expect(bridge.begin).toHaveBeenCalled();
    expect(bridge.stop).toHaveBeenCalled();
  });

  it("saves a take the page finished before begin failed", async () => {
    bridge.begin.mockRejectedValueOnce(new Error("begin timed out"));
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "finished",
      owner: "ai",
    });
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({
      path: saved.path,
      bytes: saved.byteLength,
      notesPlayed: 0,
      stoppedEarly: true,
    });
    expect(writeRecording).toHaveBeenCalledWith(
      "/tmp/recordings/take.wav",
      wav
    );
  });

  it("refuses a second start while a current take still records", async () => {
    await handlers.get("start_recording")!({});
    const second = await handlers.get("start_recording")!({});
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toMatch("already in progress");
    expect(bridge.start).toHaveBeenCalledTimes(1);
  });

  it("clears a take the page stopped on its own before starting again", async () => {
    await handlers.get("start_recording")!({});
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "error",
      owner: "ai",
    });
    const retry = await handlers.get("start_recording")!({});
    expect(retry.isError).toBeUndefined();
    expect(bridge.start).toHaveBeenCalledTimes(2);
  });

  it("keeps a take when both the stop and the status probe fail", async () => {
    await handlers.get("start_recording")!({});
    bridge.stop.mockRejectedValueOnce(new Error("stop timeout"));
    bridge.recorderStatus.mockRejectedValueOnce(new Error("status timeout"));
    const failed = await handlers.get("stop_recording")!({});
    expect(failed.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({ kind: "start", saving: false });

    bridge.stop.mockResolvedValueOnce({ wav, requestId: 13 });
    const retried = await handlers.get("stop_recording")!({});
    expect(retried.isError).toBeUndefined();
    expect(body(retried)).toMatchObject({ path: saved.path });
  });

  it("keeps a notes take when both the stop and the status probe fail", async () => {
    bridge.stop.mockRejectedValueOnce(new Error("stop timeout"));
    bridge.recorderStatus.mockRejectedValueOnce(new Error("status timeout"));
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({
      kind: "notes",
      finished: true,
      saving: false,
    });

    bridge.stop.mockResolvedValueOnce({ wav, requestId: 14 });
    const retried = await handlers.get("stop_recording")!({});
    expect(retried.isError).toBeUndefined();
    expect(body(retried)).toMatchObject({ path: saved.path });
  });

  it("keeps a take the page still holds after a failed stop and retries it", async () => {
    await handlers.get("start_recording")!({});
    bridge.stop.mockRejectedValueOnce(
      new Error("The page said the recording was 2 bytes but sent 1")
    );
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "finished",
      owner: "ai",
    });

    const failed = await handlers.get("stop_recording")!({});
    expect(failed.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({
      kind: "start",
      saving: false,
      finished: false,
    });

    bridge.stop.mockResolvedValueOnce({ wav, requestId: 12 });
    const retried = await handlers.get("stop_recording")!({});
    expect(retried.isError).toBeUndefined();
    expect(body(retried)).toMatchObject({
      path: saved.path,
      bytes: saved.byteLength,
    });
  });

  it("keeps a notes take for a retry after a failed write", async () => {
    writeRecording
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValueOnce(saved);
    const first = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(first.isError).toBe(true);
    expect(tools.isBusy()).toMatchObject({
      kind: "notes",
      finished: true,
      saving: false,
    });

    const retried = await handlers.get("stop_recording")!({});
    expect(retried.isError).toBeUndefined();
    expect(body(retried)).toMatchObject({ path: saved.path });
  });

  it("records a phrase in deferred mode before silencing old notes", async () => {
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 1000 }],
      channels: 2,
      bitDepth: 24,
      releaseMs: 0,
    });

    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({
      path: saved.path,
      bytes: saved.byteLength,
      notesPlayed: 1,
      stoppedEarly: false,
    });
    expect(bridge.start).toHaveBeenCalledWith({
      channels: 2,
      bitDepth: 24,
      deferCapture: true,
    });
    expect(bridge.start.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.cancelSequence.mock.invocationCallOrder[0]
    );
    expect(bridge.cancelSequence.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.begin.mock.invocationCallOrder[0]
    );
    expect(bridge.begin.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.playSequence.mock.invocationCallOrder[0]
    );
    expect(bridge.playSequence.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.stop.mock.invocationCallOrder[0]
    );
    expect(bridge.playSequence).toHaveBeenCalledWith(
      [{ midi: 69, ms: 1000, gapMs: undefined }],
      7
    );
    expect(bridge.notifySaved).toHaveBeenCalledWith(11, saved.path);
  });

  it("refuses record_notes while a take is current without cancelling it", async () => {
    await handlers.get("start_recording")!({});
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch("already in progress");
    expect(bridge.cancelSequence).not.toHaveBeenCalled();
  });

  it("refuses stop_recording during a notes take", async () => {
    const playing = deferred<{ played: number; stopped: boolean }>();
    bridge.playSequence.mockReturnValueOnce(playing.promise);
    const recording = handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    await vi.waitFor(() => expect(bridge.playSequence).toHaveBeenCalled());

    const refused = await handlers.get("stop_recording")!({});
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toMatch("record_notes");

    playing.resolve({ played: 1, stopped: false });
    await expect(recording).resolves.toBeDefined();
    expect(tools.isBusy()).toMatchObject({ kind: null });
  });

  it("saves a phrase that stop_all_notes cancelled early", async () => {
    bridge.playSequence.mockResolvedValueOnce({ played: 0, stopped: true });
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({
      bytes: saved.byteLength,
      notesPlayed: 0,
      stoppedEarly: true,
    });
    expect(writeRecording).toHaveBeenCalled();
  });

  it("refuses a second record_notes while the first is starting", async () => {
    const starting = deferred<unknown>();
    bridge.start.mockReturnValueOnce(starting.promise);
    const first = handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    await vi.waitFor(() => expect(bridge.start).toHaveBeenCalledTimes(1));

    const second = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toMatch("already in progress");
    expect(bridge.cancelSequence).not.toHaveBeenCalled();

    starting.resolve(undefined);
    await expect(first).resolves.toBeDefined();
    expect(bridge.cancelSequence).toHaveBeenCalledTimes(1);
  });

  it("keeps the original note error and appends the saved path", async () => {
    bridge.playSequence.mockRejectedValueOnce(new Error("note stuck"));
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("note stuck");
    expect(result.content[0].text).toContain(saved.path);
  });

  it("keeps the note error and appends the save error", async () => {
    bridge.playSequence.mockRejectedValueOnce(new Error("note stuck"));
    writeRecording.mockRejectedValueOnce(new Error("disk full"));
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("note stuck");
    expect(result.content[0].text).toContain("disk full");
    expect(tools.isBusy()).toMatchObject({ kind: "notes", finished: true });
  });

  it("stops the page take if begin fails", async () => {
    bridge.begin.mockRejectedValueOnce(new Error("not armed"));
    bridge.recorderStatus.mockResolvedValueOnce({
      attached: true,
      status: "error",
      owner: "ai",
    });
    const result = await handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    expect(result.isError).toBe(true);
    expect(bridge.stop).toHaveBeenCalled();
    expect(tools.isBusy()).toMatchObject({ starting: false, kind: null });
  });

  it("increments the epoch so an old in-flight start cannot claim again", async () => {
    const starting = deferred<unknown>();
    bridge.start.mockReturnValueOnce(starting.promise);
    const old = handlers.get("start_recording")!({});
    await vi.waitFor(() => expect(bridge.start).toHaveBeenCalledTimes(1));

    tools.resetCurrent("page replaced");
    expect(bridge.cancelPlayback).toHaveBeenCalled();
    expect(tools.isBusy()).toMatchObject({ starting: false, kind: null });

    starting.resolve(undefined);
    const oldResult = await old;
    expect(oldResult.isError).toBe(true);
    expect(bridge.stop).not.toHaveBeenCalled();

    bridge.start.mockResolvedValueOnce(undefined);
    const fresh = await handlers.get("start_recording")!({});
    expect(fresh.isError).toBeUndefined();
  });

  it("discards a notes take when the page changes during play", async () => {
    const playing = deferred<{ played: number; stopped: boolean }>();
    bridge.playSequence.mockReturnValueOnce(playing.promise);
    const recording = handlers.get("record_notes")!({
      steps: [{ note: "A4", ms: 100 }],
      releaseMs: 0,
    });
    await vi.waitFor(() => expect(bridge.playSequence).toHaveBeenCalled());

    tools.resetCurrent("page replaced");
    playing.resolve({ played: 1, stopped: false });

    const result = await recording;
    expect(result.isError).toBe(true);
    expect(bridge.stop).not.toHaveBeenCalled();
    expect(writeRecording).not.toHaveBeenCalled();
  });

  it("does not write a stop that finishes after the page changed", async () => {
    await handlers.get("start_recording")!({});
    const stopping = deferred<{ wav: Uint8Array; requestId: number }>();
    bridge.stop.mockReturnValueOnce(stopping.promise);
    const stoppingCall = handlers.get("stop_recording")!({});
    await vi.waitFor(() => expect(bridge.stop).toHaveBeenCalledTimes(1));

    tools.resetCurrent("page replaced");
    stopping.resolve({ wav, requestId: 11 });

    const result = await stoppingCall;
    expect(result.isError).toBe(true);
    expect(writeRecording).not.toHaveBeenCalled();
  });

  it("reports busy state for the play_notes gate", async () => {
    expect(tools.isBusy()).toEqual({
      starting: false,
      kind: null,
      finished: false,
      saving: false,
    });
  });
});

describe("playNotesRefusal", () => {
  const idle: RecordingBusy = {
    starting: false,
    kind: null,
    finished: false,
    saving: false,
  };
  const page = (
    status: PlayNotesPage["status"],
    owner: PlayNotesPage["owner"]
  ): PlayNotesPage => ({ attached: true, status, owner });

  it("allows idle and an active AI start take", () => {
    expect(playNotesRefusal(idle, page("idle", null))).toBeNull();
    expect(playNotesRefusal(idle, null)).toMatch("unavailable");
    expect(
      playNotesRefusal({ ...idle, kind: "start" }, page("recording", "ai"))
    ).toBeNull();
  });

  it("refuses a button take", () => {
    expect(playNotesRefusal(idle, page("recording", "button"))).toMatch(
      "Record button"
    );
  });

  it("refuses notes takes in every phase", () => {
    expect(
      playNotesRefusal({ ...idle, kind: "notes" }, page("recording", "ai"))
    ).toMatch("record_notes");
    expect(
      playNotesRefusal(
        { ...idle, kind: "notes", saving: true },
        page("recording", "ai")
      )
    ).toMatch("record_notes");
  });

  it("refuses a finished or saving take", () => {
    expect(
      playNotesRefusal({ ...idle, kind: "start", finished: true }, null)
    ).toMatch("waiting to be saved");
    expect(
      playNotesRefusal({ ...idle, kind: "start", saving: true }, null)
    ).toMatch("being saved");
    expect(playNotesRefusal(idle, page("saving", "ai"))).toMatch("saving");
    expect(playNotesRefusal(idle, page("finished", "ai"))).toMatch("finished");
    expect(playNotesRefusal(idle, page("starting", "ai"))).toMatch("starting");
  });
});
