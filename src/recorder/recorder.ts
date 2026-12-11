import { useRecordingStore } from "./recordingStore";
import { encodeWav } from "./wavEncoder";
import { resampleTo48k } from "./resample";
import { trimSilence } from "./trim";
import { recordingFileName } from "./fileName";
import { downloadWav } from "./download";
import type {
  CapturedAudio,
  RecordingOptions,
  RecordingResult,
  RecordingStatus,
  StopRecordingOptions,
} from "./types";

const WORKLET_URL = "/audio/audio-processors/pcm-recorder-processor.js";
const PROCESSOR_NAME = "pcm-recorder-processor";
const DEFAULT_MAX_DURATION_MS = 300_000;
const HARD_MAX_DURATION_MS = 300_000;
const STOP_ACK_TIMEOUT_MS = 1000;
const TARGET_SAMPLE_RATE = 48_000;

type ActiveTake = {
  ctx: AudioContext;
  node: AudioWorkletNode;
  sink: GainNode;
  source: "button" | "ai";
  channels: 1 | 2;
  bitDepth: 16 | 24;
  deferCapture: boolean;
  begun: boolean;
  stopping: boolean;
  acknowledged: boolean;
  chunks: Float32Array[][];
  startedAt: number | null;
  ackResolve: (() => void) | null;
  abortReject: ((error: Error) => void) | null;
};

const workletLoads = new WeakMap<BaseAudioContext, Promise<void>>();

let attachedContext: AudioContext | null = null;
let attachedMaster: AudioNode | null = null;
let active: ActiveTake | null = null;
let lastResult: RecordingResult | null = null;
let starting = false;
let startAttempt = 0;

const store = () => useRecordingStore.getState();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function loadWorklet(ctx: AudioContext): Promise<void> {
  let load = workletLoads.get(ctx);
  if (!load) {
    load = ctx.audioWorklet.addModule(WORKLET_URL).catch((error: unknown) => {
      workletLoads.delete(ctx);
      throw error;
    });
    workletLoads.set(ctx, load);
  }
  return load;
}

function disconnect(take: ActiveTake): void {
  try {
    attachedMaster?.disconnect(take.node);
  } catch {
    // The node may already be disconnected; nothing to undo.
  }
  try {
    take.node.port.onmessage = null;
  } catch {
    // A closed context may reject the assignment; the node is going anyway.
  }
  try {
    take.node.disconnect();
  } catch {
    // Already disconnected.
  }
  try {
    take.sink.disconnect();
  } catch {
    // Already disconnected.
  }
}

function clearHeldResult(): void {
  lastResult = null;
  store().clearLastResult();
}

function finishWithError(message: string, status: RecordingStatus = "idle"): void {
  store().setError(message);
  store().setStatus(status);
  store().setStartedAt(null);
}

function concatenate(take: ActiveTake): CapturedAudio {
  const frames = take.chunks.reduce((total, block) => total + block[0].length, 0);
  const channels = Array.from(
    { length: take.channels },
    () => new Float32Array(frames)
  );
  let offset = 0;
  for (const block of take.chunks) {
    for (let channel = 0; channel < take.channels; channel++) {
      const source = block[channel] ?? block[0];
      if (source) channels[channel].set(source, offset);
    }
    offset += block[0].length;
  }
  return { sampleRate: take.ctx.sampleRate, channels };
}

function handleWorkletMessage(take: ActiveTake, data: unknown): void {
  if (active !== take) return;
  const message = data as {
    type?: string;
    frames?: number;
    channels?: Float32Array[];
  };
  if (message.type === "chunk") {
    // Keep the worklet's final flush: it arrives after "stop" and before the
    // stopped acknowledgement, so only an acknowledged take ignores chunks.
    if (!take.begun || take.acknowledged) return;
    if (Array.isArray(message.channels) && message.channels.length > 0)
      take.chunks.push(message.channels);
    return;
  }
  if (message.type === "cap") {
    if (take.stopping) return;
    void stop({ download: take.source === "button" }).catch((error: unknown) => {
      finishWithError(errorMessage(error), "error");
    });
    return;
  }
  if (message.type === "stopped") {
    take.acknowledged = true;
    take.ackResolve?.();
    take.ackResolve = null;
  }
}

async function start(options: RecordingOptions = {}): Promise<void> {
  if (!attachedContext || !attachedMaster)
    throw new Error(
      "The recorder is not attached to the synth yet. Click the page once to start audio."
    );
  if (active || starting)
    throw new Error("A recording is already in progress. Stop it first.");
  if (attachedContext.state !== "running")
    throw new Error("Synth is off. Click the page once to start audio.");

  const attempt = ++startAttempt;
  starting = true;
  const source = options.source ?? "button";
  const channels: 1 | 2 = options.channels === 1 ? 1 : 2;
  const bitDepth: 16 | 24 = options.bitDepth === 16 ? 16 : 24;
  const maxDurationMs = Math.max(
    1,
    Math.min(options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS, HARD_MAX_DURATION_MS)
  );
  const maxFrames = Math.max(
    1,
    Math.round((attachedContext.sampleRate * maxDurationMs) / 1000)
  );
  const deferCapture = options.deferCapture === true;
  const ctx = attachedContext;
  const master = attachedMaster;

  clearHeldResult();
  store().setError(null);
  store().setSource(source);
  store().setStartedAt(null);
  store().setStatus("starting");

  let node: AudioWorkletNode | null = null;
  let sink: GainNode | null = null;
  try {
    if (
      typeof AudioWorkletNode === "undefined" ||
      typeof ctx.audioWorklet?.addModule !== "function"
    )
      throw new Error(
        "This browser has no AudioWorklet, so the synth cannot be recorded."
      );
    await loadWorklet(ctx);
    if (attempt !== startAttempt)
      throw new Error("The recording start was cancelled.");
    if (!attachedContext || !attachedMaster)
      throw new Error("The recorder was detached while it was starting.");
    node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: "explicit",
      processorOptions: { channels, maxFrames, deferCapture },
    });
    sink = ctx.createGain();
    sink.gain.value = 0;
    master.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);

    const take: ActiveTake = {
      ctx,
      node,
      sink,
      source,
      channels,
      bitDepth,
      deferCapture,
      begun: !deferCapture,
      stopping: false,
      acknowledged: false,
      chunks: [],
      startedAt: null,
      ackResolve: null,
      abortReject: null,
    };
    node.port.onmessage = (event: MessageEvent) => {
      handleWorkletMessage(take, event.data);
    };
    active = take;
    store().setStatus(deferCapture ? "starting" : "recording");
    if (!deferCapture) {
      take.startedAt = Date.now();
      store().setStartedAt(take.startedAt);
      node.port.postMessage({ type: "begin" });
    }
  } catch (error) {
    if (node) {
      try {
        master.disconnect(node);
      } catch {
        // Not connected yet.
      }
      try {
        node.disconnect();
      } catch {
        // Not connected yet.
      }
    }
    try {
      sink?.disconnect();
    } catch {
      // Not connected yet.
    }
    if (attempt === startAttempt) {
      active = null;
      finishWithError(errorMessage(error));
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    if (attempt === startAttempt) starting = false;
  }
}

function begin(): void {
  if (!active) throw new Error("No recording is starting.");
  if (active.begun) return;
  active.begun = true;
  active.startedAt = Date.now();
  active.node.port.postMessage({ type: "begin" });
  store().setStartedAt(active.startedAt);
  store().setStatus("recording");
}

async function stop(
  options: StopRecordingOptions = {}
): Promise<RecordingResult | null> {
  if (!active && starting)
    throw new Error("The recording is still starting. Try again in a moment.");
  if (active) {
    if (active.stopping)
      throw new Error("The recording is already being saved.");
    if (options.forAi && active.source !== "ai")
      throw new Error(
        "This recording was started from the Record button, so the AI cannot save it."
      );
    const take = active;
    take.stopping = true;
    store().setStatus("saving");

    const ack = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (take.ackResolve === finish) {
          take.ackResolve = null;
          resolve();
        }
      }, STOP_ACK_TIMEOUT_MS);
      function finish(): void {
        clearTimeout(timer);
        resolve();
      }
      take.ackResolve = finish;
    });
    const aborted = new Promise<never>((_, reject) => {
      take.abortReject = reject;
    });

    try {
      take.node.port.postMessage({ type: "stop" });
    } catch {
      // A closed context will never answer; the blocks we have still work.
    }

    try {
      await Promise.race([ack, aborted]);
    } catch (error) {
      take.abortReject = null;
      active = null;
      disconnect(take);
      // abort() already set status "error"; do not downgrade it to idle.
      if (store().status !== "error") finishWithError(errorMessage(error));
      throw error;
    }
    take.abortReject = null;
    active = null;
    disconnect(take);

    try {
      const captured = concatenate(take);
      take.chunks = [];
      const trimmed = trimSilence(captured);
      if (trimmed.channels[0].length === 0)
        throw new Error("The recording was silent, so there is nothing to save.");
      const resampled = resampleTo48k(trimmed);
      const wav = encodeWav(resampled, take.bitDepth);
      const durationSeconds = resampled.channels[0].length / TARGET_SAMPLE_RATE;
      const result: RecordingResult = {
        wav,
        fileName: recordingFileName(),
        source: take.source,
        requestId: options.requestId,
        durationSeconds,
        sampleRate: TARGET_SAMPLE_RATE,
        channels: take.channels,
        bitsPerSample: take.bitDepth,
        byteLength: wav.byteLength,
      };

      if (options.discard) {
        clearHeldResult();
        store().setError(null);
        store().setStatus("idle");
        store().setStartedAt(null);
        return null;
      }

      lastResult = result;
      store().setLastResult(result);
      store().setError(null);

      if (options.download) {
        downloadWav(result);
        clearHeldResult();
        store().setStatus("idle");
        store().setStartedAt(null);
      } else if (take.source === "ai") {
        store().setStatus("finished");
        store().setStartedAt(null);
      } else {
        store().setStatus("idle");
        store().setStartedAt(null);
      }
      return result;
    } catch (error) {
      clearHeldResult();
      finishWithError(errorMessage(error));
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  if (lastResult) {
    if (options.forAi && lastResult.source !== "ai")
      throw new Error(
        "This recording was started from the Record button, so the AI cannot save it."
      );
    if (options.discard) {
      clearHeldResult();
      store().setStatus("idle");
      store().setStartedAt(null);
      return null;
    }
    if (options.requestId !== undefined) {
      lastResult = { ...lastResult, requestId: options.requestId };
      store().setLastResult(lastResult);
    }
    if (options.download) {
      const result = lastResult;
      downloadWav(result);
      clearHeldResult();
      store().setStatus("idle");
      store().setStartedAt(null);
      return result;
    }
    return lastResult;
  }

  throw new Error("Nothing is recording.");
}

function abort(reason: string): void {
  startAttempt++;
  starting = false;
  if (active) {
    const take = active;
    active = null;
    take.abortReject?.(new Error(reason));
    take.abortReject = null;
    take.ackResolve?.();
    take.ackResolve = null;
    disconnect(take);
  }
  clearHeldResult();
  finishWithError(reason, "error");
}

function detach(): void {
  startAttempt++;
  starting = false;
  if (active) {
    const take = active;
    active = null;
    take.abortReject?.(new Error("The recorder was disconnected."));
    take.abortReject = null;
    take.ackResolve?.();
    take.ackResolve = null;
    disconnect(take);
  }
  attachedContext = null;
  attachedMaster = null;
  store().setAttached(false);
  store().setStatus("idle");
  store().setStartedAt(null);
}

function attach(ctx: AudioContext, masterGain: AudioNode): void {
  attachedContext = ctx;
  attachedMaster = masterGain;
  store().setAttached(true);
}

function confirmSaved(requestId: number): void {
  const state = store();
  if (state.lastRequestId !== requestId) return;
  clearHeldResult();
  state.setError(null);
  state.setStatus("idle");
  state.setStartedAt(null);
}

function saveFailed(requestId: number, error: string): void {
  const state = store();
  if (state.lastRequestId !== requestId) return;
  state.setError(error);
  state.setStatus("finished");
}

function getElapsedMs(): number {
  const startedAt = active?.startedAt ?? store().startedAt;
  if (!startedAt) return 0;
  return Math.max(0, Date.now() - startedAt);
}

export type Recorder = {
  attach: typeof attach;
  detach: typeof detach;
  readonly isAttached: boolean;
  readonly status: RecordingStatus;
  start: typeof start;
  begin: typeof begin;
  stop: typeof stop;
  abort: typeof abort;
  confirmSaved: typeof confirmSaved;
  saveFailed: typeof saveFailed;
  getElapsedMs: typeof getElapsedMs;
};

const recorder: Recorder = {
  attach,
  detach,
  start,
  begin,
  stop,
  abort,
  confirmSaved,
  saveFailed,
  getElapsedMs,
  get isAttached() {
    return attachedContext !== null && attachedMaster !== null;
  },
  get status() {
    return store().status;
  },
};

/** The button and the AI bridge share one take. */
export function getRecorder(): Recorder {
  return recorder;
}
