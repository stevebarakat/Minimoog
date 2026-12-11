import { getRecorder } from "@/recorder/recorder";
import { useRecordingStore } from "@/recorder/recordingStore";
import type {
  BridgeRecorderStatus,
  BridgeRecordingFile,
  BridgeRecordingRequest,
  BridgeRequest,
} from "./protocol";

export type RecordingBridgeReply =
  | {
      result: {
        recording: true;
        channels: 1 | 2;
        bitDepth: 16 | 24;
        fileSampleRate: 48000;
      };
    }
  | { result: { began: true } }
  | { result: BridgeRecorderStatus }
  | { result: BridgeRecordingFile; wav: Uint8Array };

const RECORDING_TYPES = new Set([
  "startRecording",
  "stopRecording",
  "beginRecording",
  "recorderStatus",
]);

/** True for the four recording messages, so they never reach the control switch. */
export function isRecordingRequest(
  request: BridgeRequest
): request is BridgeRecordingRequest {
  return RECORDING_TYPES.has((request as { type?: string }).type ?? "");
}

function statusOwner(): "button" | "ai" | null {
  const state = useRecordingStore.getState();
  if (state.status === "idle" || state.status === "error") return null;
  return state.source;
}

/**
 * Turns the AI's start, begin and stop requests into recorder calls and hands
 * the finished WAV bytes back to the bridge. The page chooses no path.
 */
export async function handleRecordingRequest(
  request: BridgeRecordingRequest
): Promise<RecordingBridgeReply> {
  const recorder = getRecorder();

  switch (request.type) {
    case "startRecording": {
      const channels = request.options.channels === 1 ? 1 : 2;
      const bitDepth = request.options.bitDepth === 16 ? 16 : 24;
      await recorder.start({
        channels,
        bitDepth,
        source: "ai",
        deferCapture: request.options.deferCapture === true,
      });
      return {
        result: {
          recording: true as const,
          channels,
          bitDepth,
          fileSampleRate: 48000 as const,
        },
      };
    }
    case "beginRecording": {
      recorder.begin();
      return { result: { began: true as const } };
    }
    case "stopRecording": {
      const result = await recorder.stop({
        download: false,
        forAi: true,
        requestId: request.id,
      });
      if (!result) throw new Error("Nothing is recording.");
      return {
        result: {
          fileName: result.fileName,
          byteLength: result.byteLength,
          durationSeconds: result.durationSeconds,
          sampleRate: result.sampleRate,
          channels: result.channels,
          bitsPerSample: result.bitsPerSample,
        },
        wav: result.wav,
      };
    }
    case "recorderStatus": {
      const state = useRecordingStore.getState();
      return {
        result: {
          attached: state.attached,
          status: state.status,
          owner: statusOwner(),
        },
      };
    }
  }
}

/** A dropped AI link discards the AI take, never a take the button owns. */
export function abortAiTake(reason: string): void {
  const state = useRecordingStore.getState();
  if (state.source !== "ai") return;
  if (
    state.status === "starting" ||
    state.status === "recording" ||
    state.status === "saving" ||
    state.status === "finished"
  )
    getRecorder().abort(reason);
}

export function confirmSaved(requestId: number): void {
  getRecorder().confirmSaved(requestId);
}

export function saveFailed(requestId: number, error: string): void {
  getRecorder().saveFailed(requestId, error);
}
