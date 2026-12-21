import { afterEach, describe, expect, it } from "vitest";
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { encodeWav } from "../../src/recorder/wavEncoder.ts";
import {
  RECORDINGS_DIR,
  resolveTarget,
  writeRecording,
} from "../recordings";

const roots: string[] = [];

async function tempDir(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "minimoog-rec-"));
  roots.push(root);
  return root;
}

function wav(
  frames = 4800,
  channels: 1 | 2 = 2,
  bits: 16 | 24 = 24,
  rate = 48000
): Uint8Array {
  return encodeWav(
    {
      sampleRate: rate,
      channels: Array.from(
        { length: channels },
        () => new Float32Array(frames).fill(0.1)
      ),
    },
    bits
  );
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true })));
});

describe("recordings", () => {
  it("puts the default folder under the repo, not the terminal", async () => {
    expect(path.isAbsolute(RECORDINGS_DIR)).toBe(true);
    expect(path.basename(RECORDINGS_DIR)).toBe("recordings");
    expect(path.dirname(RECORDINGS_DIR)).toBe(process.cwd());
    const target = await resolveTarget({
      defaultDir: await tempDir(),
      date: new Date(2026, 0, 2, 3, 4, 5),
    });
    expect(path.basename(target)).toBe("minimoog_2026-01-02_03-04-05.wav");
  });

  it("does not depend on the terminal's current folder", async () => {
    const before = process.cwd();
    const elsewhere = await tempDir();
    process.chdir(elsewhere);
    try {
      expect(path.dirname(RECORDINGS_DIR)).toBe(before);
    } finally {
      process.chdir(before);
    }
  });

  it("refuses a relative path, a folder and another extension", async () => {
    await expect(resolveTarget({ outputPath: "recordings/a.wav" })).rejects.toThrow(
      "absolute"
    );
    await expect(resolveTarget({ outputPath: "/tmp/a.mp3" })).rejects.toThrow(
      ".wav"
    );
    const folder = await tempDir();
    await expect(resolveTarget({ outputPath: folder })).rejects.toThrow(".wav");
    const dotWavFolder = path.join(folder, "take.wav");
    await mkdir(dotWavFolder);
    await expect(resolveTarget({ outputPath: dotWavFolder })).rejects.toThrow(
      "folder"
    );
  });

  it("creates a missing parent folder for an explicit path", async () => {
    const root = await tempDir();
    const target = path.join(root, "nested", "deeper", "take.wav");
    await resolveTarget({ outputPath: target });
    expect((await stat(path.join(root, "nested", "deeper"))).isDirectory()).toBe(
      true
    );
  });

  it("adds _2 and _3 when an automatic name already exists", async () => {
    const root = await tempDir();
    const date = new Date(2026, 5, 6, 7, 8, 9);
    const first = await resolveTarget({ defaultDir: root, date });
    await writeRecording(first, wav());
    const second = await resolveTarget({ defaultDir: root, date });
    expect(path.basename(second)).toBe("minimoog_2026-06-06_07-08-09_2.wav");
    await writeRecording(second, wav());
    const third = await resolveTarget({ defaultDir: root, date });
    expect(path.basename(third)).toBe("minimoog_2026-06-06_07-08-09_3.wav");
  });

  it("overwrites an explicit file", async () => {
    const root = await tempDir();
    const target = path.join(root, "take.wav");
    await writeFile(target, "old");
    const saved = await writeRecording(target, wav(480));
    expect(saved.byteLength).toBeGreaterThan(44);
  });

  it("returns the header facts and the duration from the data size", async () => {
    const root = await tempDir();
    const target = path.join(root, "take.wav");
    const saved = await writeRecording(target, wav(48000, 2, 24));
    expect(saved).toMatchObject({
      path: target,
      sampleRate: 48000,
      channels: 2,
      bitsPerSample: 24,
      durationSeconds: 1,
    });
    expect(saved.byteLength).toBe(44 + 48000 * 2 * 3);
  });

  it("accepts 16-bit and mono files", async () => {
    const root = await tempDir();
    const saved = await writeRecording(
      path.join(root, "take.wav"),
      wav(24000, 1, 16)
    );
    expect(saved).toMatchObject({
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 0.5,
    });
  });

  it("refuses a file that is not RIFF/WAVE", async () => {
    const root = await tempDir();
    const bad = wav(480);
    bad[0] = 0;
    await expect(
      writeRecording(path.join(root, "take.wav"), bad)
    ).rejects.toThrow("RIFF");
  });

  it("refuses a file whose stated length does not match", async () => {
    const root = await tempDir();
    const good = wav(480);
    const truncated = good.slice(0, good.length - 10);
    await expect(
      writeRecording(path.join(root, "take.wav"), truncated)
    ).rejects.toThrow("header says");
  });

  it("refuses a rate other than 48 kHz", async () => {
    const root = await tempDir();
    await expect(
      writeRecording(path.join(root, "take.wav"), wav(480, 2, 24, 44100))
    ).rejects.toThrow("44100");
  });

  it("leaves no temporary file behind when the folder cannot be written", async () => {
    const root = await tempDir();
    const target = path.join(root, "take.wav");
    await chmod(root, 0o555);
    try {
      await expect(writeRecording(target, wav(480))).rejects.toThrow();
    } finally {
      await chmod(root, 0o755);
    }
    expect(await readdir(root)).toEqual([]);
  });

  it("leaves no temporary file behind when the header is bad", async () => {
    const root = await tempDir();
    const bad = wav(480);
    bad[0] = 0;
    await expect(
      writeRecording(path.join(root, "take.wav"), bad)
    ).rejects.toThrow();
    expect(await readdir(root)).toEqual([]);
  });
});
