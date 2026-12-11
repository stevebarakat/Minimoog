/** Non-interleaved captured audio: one Float32Array per channel. */
export type CapturedAudio = {
  sampleRate: number;
  channels: Float32Array[];
};

export type RecordingChannelCount = 1 | 2;
export type RecordingBitDepth = 16 | 24;

export type RecordingOptions = {
  channels?: RecordingChannelCount;
  bitDepth?: RecordingBitDepth;
  maxDurationMs?: number;
  source?: "button" | "ai";
  deferCapture?: boolean;
};

export type RecordingResult = {
  wav: Uint8Array;
  fileName: string;
  source: "button" | "ai";
  requestId?: number;
  durationSeconds: number;
  sampleRate: 48000;
  channels: RecordingChannelCount;
  bitsPerSample: RecordingBitDepth;
  byteLength: number;
};

export type RecordingStatus =
  | "idle"
  | "starting"
  | "recording"
  | "saving"
  | "finished"
  | "error";

export type StopRecordingOptions = {
  download?: boolean;
  discard?: boolean;
  forAi?: boolean;
  requestId?: number;
};
