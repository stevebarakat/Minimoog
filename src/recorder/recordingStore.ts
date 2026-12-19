import { create } from "zustand";
import type { RecordingResult, RecordingStatus } from "./types";

export type RecordingSource = "button" | "ai";

export type RecordingStore = {
  status: RecordingStatus;
  startedAt: number | null;
  source: RecordingSource;
  attached: boolean;
  error: string | null;
  lastFileName: string | null;
  lastResult: RecordingResult | null;
  lastRequestId: number | null;
  setStatus: (status: RecordingStatus) => void;
  setStartedAt: (startedAt: number | null) => void;
  setSource: (source: RecordingSource) => void;
  setAttached: (attached: boolean) => void;
  setError: (error: string | null) => void;
  setLastResult: (result: RecordingResult | null) => void;
  setLastRequestId: (requestId: number | null) => void;
  clearLastResult: () => void;
};

const initialState = {
  status: "idle" as RecordingStatus,
  startedAt: null,
  source: "button" as RecordingSource,
  attached: false,
  error: null,
  lastFileName: null,
  lastResult: null,
  lastRequestId: null,
};

export const useRecordingStore = create<RecordingStore>()((set) => ({
  ...initialState,
  setStatus: (status) => set({ status }),
  setStartedAt: (startedAt) => set({ startedAt }),
  setSource: (source) => set({ source }),
  setAttached: (attached) => set({ attached }),
  setError: (error) => set({ error }),
  setLastResult: (lastResult) =>
    set({
      lastResult,
      lastFileName: lastResult?.fileName ?? null,
      lastRequestId: lastResult?.requestId ?? null,
    }),
  setLastRequestId: (lastRequestId) => set({ lastRequestId }),
  clearLastResult: () =>
    set({ lastResult: null, lastFileName: null, lastRequestId: null }),
}));

/** Test seam: puts the store back to its starting values. */
export function resetRecordingStore(): void {
  useRecordingStore.setState(initialState);
}
