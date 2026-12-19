import type { RecordingResult } from "./types";

/**
 * Saves a finished take under its own name. The recorder is the only caller,
 * so a click and the five-minute cap cannot double-download.
 */
export function downloadWav(
  result: Pick<RecordingResult, "wav" | "fileName">
): void {
  const blob = new Blob([result.wav], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = result.fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
