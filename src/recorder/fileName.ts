function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

/**
 * `minimoog_YYYY-MM-DD_HH-mm-ss.wav` in local time. Pure: it touches no
 * filesystem, so the browser and the server can share it. The server adds the
 * `_2` / `_3` suffix when a name already exists.
 */
export function recordingFileName(date: Date = new Date()): string {
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `minimoog_${stamp}.wav`;
}
