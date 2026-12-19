import { randomBytes } from "node:crypto";
import { access, mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordingFileName } from "../src/recorder/fileName.ts";

/**
 * <repo>/recordings/, worked out from this module rather than the terminal's
 * folder. `path.dirname(fileURLToPath(...))` is used instead of
 * `new URL("../recordings/", import.meta.url)` because Vite rewrites that
 * pattern as an asset URL under the jsdom test environment.
 */
export const RECORDINGS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "recordings"
);

export type ResolveTargetOptions = {
  outputPath?: string;
  date?: Date;
  defaultDir?: string;
};

export type SavedRecording = {
  path: string;
  byteLength: number;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
};

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function temporaryPath(directory: string): string {
  return path.join(
    directory,
    `.minimoog-${process.pid}-${randomBytes(4).toString("hex")}.tmp`
  );
}

async function probeWritable(directory: string): Promise<void> {
  const probe = temporaryPath(directory);
  try {
    await writeFile(probe, Buffer.alloc(1024 * 1024));
  } catch (error) {
    throw new Error(
      `The recordings folder is not writable: ${directory} (${(error as Error).message})`
    );
  } finally {
    await unlink(probe).catch(() => undefined);
  }
}

function automaticName(date: Date | undefined, attempt: number): string {
  const base = recordingFileName(date);
  if (attempt === 1) return base;
  return base.replace(/\.wav$/i, `_${attempt}.wav`);
}

/**
 * Chooses the exact absolute path, creates a missing parent folder and probes
 * that it is writable before the recorder is asked to start. An explicit path
 * is overwritten; an automatic name gets _2, _3 when it already exists.
 */
export async function resolveTarget({
  outputPath,
  date,
  defaultDir = RECORDINGS_DIR,
}: ResolveTargetOptions = {}): Promise<string> {
  if (outputPath !== undefined) {
    if (typeof outputPath !== "string" || outputPath.trim() === "")
      throw new Error("outputPath must be an absolute .wav file path");
    if (!path.isAbsolute(outputPath))
      throw new Error(
        `outputPath must be an absolute path, got "${outputPath}"`
      );
    if (path.extname(outputPath).toLowerCase() !== ".wav")
      throw new Error(`outputPath must end in .wav, got "${outputPath}"`);
    const target = path.resolve(outputPath);
    try {
      const info = await stat(target);
      if (info.isDirectory())
        throw new Error(`outputPath is a folder, not a file: ${target}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const directory = path.dirname(target);
    await mkdir(directory, { recursive: true });
    await probeWritable(directory);
    return target;
  }

  await mkdir(defaultDir, { recursive: true });
  let attempt = 1;
  let target = path.join(defaultDir, automaticName(date, attempt));
  while (await exists(target)) {
    attempt++;
    target = path.join(defaultDir, automaticName(date, attempt));
  }
  await probeWritable(defaultDir);
  return target;
}

type WavInfo = {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataSize: number;
  durationSeconds: number;
};

function readWavInfo(bytes: Uint8Array): WavInfo {
  if (bytes.length < 44)
    throw new Error("The recording is too small to be a WAV file");
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, length: number) =>
    view.toString("ascii", offset, offset + length);

  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE")
    throw new Error("The recording is not a RIFF/WAVE file");
  if (ascii(12, 4) !== "fmt " || view.readUInt32LE(16) !== 16)
    throw new Error("The recording has no standard fmt chunk");
  if (view.readUInt16LE(20) !== 1)
    throw new Error("The recording is not uncompressed PCM");
  const channels = view.readUInt16LE(22);
  const sampleRate = view.readUInt32LE(24);
  const bitsPerSample = view.readUInt16LE(34);
  if (channels !== 1 && channels !== 2)
    throw new Error(`The recording has ${channels} channels; expected 1 or 2`);
  if (sampleRate !== 48000)
    throw new Error(`The recording is ${sampleRate} Hz; expected 48000 Hz`);
  if (bitsPerSample !== 16 && bitsPerSample !== 24)
    throw new Error(
      `The recording is ${bitsPerSample}-bit; expected 16 or 24 bit`
    );
  if (ascii(36, 4) !== "data")
    throw new Error("The recording has no data chunk");
  const dataSize = view.readUInt32LE(40);
  const expectedLength = 44 + dataSize + (dataSize % 2);
  if (bytes.length !== expectedLength)
    throw new Error(
      `The recording is ${bytes.length} bytes but its header says ${expectedLength}`
    );

  const bytesPerFrame = channels * (bitsPerSample / 8);
  const frames = dataSize / bytesPerFrame;
  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataSize,
    durationSeconds: frames / sampleRate,
  };
}

/**
 * Validates the WAV header, then writes a temporary file in the destination
 * folder and renames it into place, so a half-written file is never left.
 */
export async function writeRecording(
  target: string,
  bytes: Uint8Array
): Promise<SavedRecording> {
  const info = readWavInfo(bytes);
  const directory = path.dirname(target);
  await mkdir(directory, { recursive: true });
  const temporary = temporaryPath(directory);
  try {
    await writeFile(temporary, bytes);
    try {
      await rename(temporary, target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Only the "cannot replace an existing file" errors are retried.
      if (
        code !== "EEXIST" &&
        code !== "EPERM" &&
        code !== "EACCES" &&
        code !== "ENOTEMPTY"
      )
        throw error;
      await unlink(target).catch(() => undefined);
      await rename(temporary, target);
    }
  } finally {
    await unlink(temporary).catch(() => undefined);
  }

  return {
    path: target,
    byteLength: bytes.byteLength,
    durationSeconds: info.durationSeconds,
    sampleRate: info.sampleRate,
    channels: info.channels,
    bitsPerSample: info.bitsPerSample,
  };
}
