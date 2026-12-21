import type { WebSocket } from "ws";
import type {
  BridgeRecorderStatus,
  BridgeRequest,
  BridgeResponse,
  RecordingBitDepth,
  RecordingChannelCount,
} from "../src/aiBridge/protocol.ts";
import type { UploadCollector } from "./upload.ts";

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
export type PageRequest = WithoutId<BridgeRequest>;

export type StartOptions = {
  channels: RecordingChannelCount;
  bitDepth: RecordingBitDepth;
  deferCapture?: boolean;
};

export type Bridge = {
  send: (request: PageRequest, timeoutMs?: number) => Promise<unknown>;
  startRecording: (options: StartOptions) => Promise<unknown>;
  beginRecording: () => Promise<unknown>;
  stopRecording: () => Promise<{ wav: Uint8Array; requestId: number }>;
  cancelSequence: () => Promise<number>;
  cancelPlayback: () => void;
  isCancelled: (generation: number) => boolean;
  isConnected: () => boolean;
  recorderStatus: () => Promise<BridgeRecorderStatus>;
  notifySaved: (id: number, path: string) => void;
  notifySaveFailed: (id: number, error: string) => void;
  handleMessage: (socket: WebSocket, data: unknown, isBinary: boolean) => void;
  handleClose: (socket: WebSocket) => void;
};

export type BridgeOptions = {
  getSocket: () => WebSocket | null;
  getStartError: () => string | null;
  collector: UploadCollector;
  defaultTimeoutMs?: number;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const CONTROL_TIMEOUT_MS = 5000;
const START_TIMEOUT_MS = 10000;
const BEGIN_TIMEOUT_MS = 10000;
const STOP_TIMEOUT_MS = 60000;
export const NO_PAGE_MESSAGE =
  "No Minimoog page connected. Open the dev page with ?ai in the URL, e.g. http://localhost:5173/?ai";

/**
 * Keeps one page connection in step. The socket is read through getSocket on
 * every call, so the bridge survives the server starting before the page
 * connects, a reconnect, or a replaced page.
 */
export function createBridge({
  getSocket,
  getStartError,
  collector,
  defaultTimeoutMs = CONTROL_TIMEOUT_MS,
}: BridgeOptions): Bridge {
  let nextId = 1;
  let playGeneration = 0;
  const pending = new Map<number, Pending>();

  function beginRequest(
    request: PageRequest,
    timeoutMs: number,
    beforeSend?: (id: number) => void
  ): { id: number; promise: Promise<unknown> } {
    const startError = getStartError();
    if (startError) return { id: -1, promise: Promise.reject(new Error(startError)) };
    const socket = getSocket();
    if (!socket) return { id: -1, promise: Promise.reject(new Error(NO_PAGE_MESSAGE)) };

    const id = nextId++;
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("The page did not answer in time"));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      beforeSend?.(id);
      try {
        socket.send(JSON.stringify({ ...request, id }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    return { id, promise };
  }

  function send(
    request: PageRequest,
    timeoutMs: number = defaultTimeoutMs
  ): Promise<unknown> {
    return beginRequest(request, timeoutMs).promise;
  }

  function notify(message: object): void {
    const socket = getSocket();
    if (!socket) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // Best effort: a saved file is still a saved file.
    }
  }

  return {
    send,

    startRecording: (options) =>
      send({ type: "startRecording", options }, START_TIMEOUT_MS),

    beginRecording: () => send({ type: "beginRecording" }, BEGIN_TIMEOUT_MS),

    async stopRecording() {
      const { id, promise } = beginRequest(
        { type: "stopRecording" },
        STOP_TIMEOUT_MS,
        (requestId) => collector.expect(requestId)
      );
      try {
        const result = (await promise) as { byteLength?: number } | undefined;
        collector.close(id, result?.byteLength ?? 0);
        const upload = collector.take();
        collector.reset();
        if (!upload) throw new Error("The page sent no recording data");
        return { wav: upload.wav, requestId: upload.requestId };
      } catch (error) {
        collector.reset();
        throw error instanceof Error ? error : new Error(String(error));
      }
    },

    async cancelSequence() {
      playGeneration++;
      const generation = playGeneration;
      await send({ type: "allNotesOff" }).catch(() => undefined);
      return generation;
    },

    // Used when the page is replaced: stop a running phrase without sending
    // anything to the new page.
    cancelPlayback: () => {
      playGeneration++;
    },

    isCancelled: (generation) => generation !== playGeneration,

    isConnected: () => getSocket() !== null,

    async recorderStatus() {
      return (await send({ type: "recorderStatus" })) as BridgeRecorderStatus;
    },

    notifySaved: (id, path) =>
      notify({ type: "recordingSaved", id, path }),

    notifySaveFailed: (id, error) =>
      notify({ type: "recordingSaveFailed", id, error }),

    handleMessage(socket, data, isBinary) {
      if (socket !== getSocket()) return;
      if (isBinary) {
        const buffer = Buffer.isBuffer(data)
          ? data
          : Buffer.from(data as Uint8Array);
        collector.push(buffer);
        return;
      }
      let response: BridgeResponse;
      try {
        response = JSON.parse(String(data)) as BridgeResponse;
      } catch {
        return;
      }
      if (typeof response?.id !== "number") return;
      const waiting = pending.get(response.id);
      if (!waiting) return;
      clearTimeout(waiting.timer);
      pending.delete(response.id);
      if (response.ok) waiting.resolve(response.result);
      else waiting.reject(new Error(response.error));
    },

    handleClose(socket) {
      if (socket !== getSocket()) return;
      for (const waiting of pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error("The page closed"));
      }
      pending.clear();
      collector.reset();
    },
  };
}
