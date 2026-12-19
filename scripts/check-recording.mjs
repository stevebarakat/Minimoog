#!/usr/bin/env node
/**
 * Reads a finished Minimoog WAV and reports its rate, bit depth, channels,
 * frames, duration, peak and pitch. Exits 1 when an expectation fails.
 *
 *   node scripts/check-recording.mjs --self-test
 *   node scripts/check-recording.mjs <file.wav> --expect-hz 440 \
 *     --tolerance-hz 5 --expect-bits 24 --expect-rate 48000 --expect-channels 2
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const DEFAULTS = { toleranceHz: 5, windowSeconds: 0.25 };

function usage() {
  console.error(
    [
      "Usage:",
      "  node scripts/check-recording.mjs --self-test",
      "  node scripts/check-recording.mjs <file.wav> [options]",
      "",
      "Options:",
      "  --expect-hz N          fail unless the pitch is within the tolerance",
      "  --tolerance-hz N       pitch tolerance in Hz (default 5)",
      "  --expect-bits N        expect 16 or 24",
      "  --expect-rate N        expect a sample rate, e.g. 48000",
      "  --expect-channels N    expect 1 or 2",
      "  --max-peak N           fail when the peak is above N (e.g. 0.999)",
    ].join("\n")
  );
}

function parseArgs(argv) {
  const options = {
    selfTest: false,
    help: false,
    file: null,
    expectHz: null,
    toleranceHz: DEFAULTS.toleranceHz,
    expectBits: null,
    expectRate: null,
    expectChannels: null,
    maxPeak: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const number = (name) => {
      const raw = argv[++i];
      const value = Number(raw);
      if (raw === undefined || raw.trim() === "" || !Number.isFinite(value))
        throw new Error(`${name} needs a number`);
      return value;
    };
    if (arg === "--self-test") options.selfTest = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--expect-hz") options.expectHz = number("--expect-hz");
    else if (arg === "--tolerance-hz")
      options.toleranceHz = number("--tolerance-hz");
    else if (arg === "--expect-bits")
      options.expectBits = number("--expect-bits");
    else if (arg === "--expect-rate")
      options.expectRate = number("--expect-rate");
    else if (arg === "--expect-channels")
      options.expectChannels = number("--expect-channels");
    else if (arg === "--max-peak") options.maxPeak = number("--max-peak");
    else if (arg.startsWith("--")) {
      throw new Error(`Unknown option ${arg}`);
    } else if (options.file === null) options.file = arg;
    else throw new Error(`Unexpected argument ${arg}`);
  }
  return options;
}

function readWav(bytes) {
  if (bytes.length < 12)
    throw new Error("Not a WAV: the file is shorter than a RIFF header");
  if (bytes.toString("ascii", 0, 4) !== "RIFF")
    throw new Error("Not a WAV: no RIFF at the start");
  if (bytes.toString("ascii", 8, 12) !== "WAVE")
    throw new Error("Not a WAV: no WAVE after RIFF");

  let format = null;
  let data = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    const end = Math.min(body + size, bytes.length);
    if (id === "fmt ") {
      if (size < 16) throw new Error("The fmt chunk is too small");
      format = {
        audioFormat: bytes.readUInt16LE(body),
        channels: bytes.readUInt16LE(body + 2),
        sampleRate: bytes.readUInt32LE(body + 4),
        bitsPerSample: bytes.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      if (body + size > bytes.length)
        throw new Error("The WAV data chunk is truncated");
      data = { offset: body, size };
    }
    offset = body + size + (size % 2);
  }

  if (!format) throw new Error("The WAV has no fmt chunk");
  if (!data) throw new Error("The WAV has no data chunk");
  if (format.audioFormat !== 1)
    throw new Error(`Unsupported audio format ${format.audioFormat}; expected PCM`);
  if (format.channels !== 1 && format.channels !== 2)
    throw new Error(`Unsupported channel count ${format.channels}`);
  if (format.bitsPerSample !== 16 && format.bitsPerSample !== 24)
    throw new Error(`Unsupported bit depth ${format.bitsPerSample}`);

  const bytesPerSample = format.bitsPerSample / 8;
  const frameBytes = format.channels * bytesPerSample;
  const frames = Math.floor(data.size / frameBytes);
  const channels = Array.from(
    { length: format.channels },
    () => new Float32Array(frames)
  );

  for (let frame = 0; frame < frames; frame++) {
    const base = data.offset + frame * frameBytes;
    for (let channel = 0; channel < format.channels; channel++) {
      const at = base + channel * bytesPerSample;
      if (format.bitsPerSample === 16) {
        channels[channel][frame] = bytes.readInt16LE(at) / 0x8000;
      } else {
        let value =
          bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
        if (value & 0x800000) value -= 0x1000000;
        channels[channel][frame] = value / 0x800000;
      }
    }
  }

  return {
    sampleRate: format.sampleRate,
    bitsPerSample: format.bitsPerSample,
    channels: format.channels,
    frames,
    durationSeconds: frames / format.sampleRate,
    channelsData: channels,
  };
}

function peakOf(channels) {
  let peak = 0;
  for (const channel of channels)
    for (let i = 0; i < channel.length; i++) {
      const value = Math.abs(channel[i]);
      if (value > peak) peak = value;
    }
  return peak;
}

function monoOf(channels) {
  const frames = channels[0].length;
  const mono = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (const channel of channels) sum += channel[i];
    mono[i] = sum / channels.length;
  }
  return mono;
}

function loudestWindow(mono, sampleRate, windowSeconds) {
  const size = Math.min(
    mono.length,
    Math.max(64, Math.round(windowSeconds * sampleRate))
  );
  if (mono.length <= size) return mono;
  const step = Math.max(1, Math.floor(size / 4));
  let bestStart = 0;
  let bestEnergy = -1;
  for (let start = 0; start + size <= mono.length; start += step) {
    let energy = 0;
    for (let i = 0; i < size; i++) energy += mono[start + i] * mono[start + i];
    if (energy > bestEnergy) {
      bestEnergy = energy;
      bestStart = start;
    }
  }
  return mono.slice(bestStart, bestStart + size);
}

function detectPitch(channels, sampleRate) {
  const mono = loudestWindow(
    monoOf(channels),
    sampleRate,
    DEFAULTS.windowSeconds
  );
  const mean = mono.reduce((sum, value) => sum + value, 0) / mono.length;
  const data = Float64Array.from(mono, (value) => value - mean);

  const minLag = Math.max(2, Math.floor(sampleRate / 4000));
  const maxLag = Math.min(
    Math.floor(data.length / 2),
    Math.ceil(sampleRate / 50)
  );
  if (maxLag <= minLag) return null;

  const correlation = new Float64Array(maxLag + 2);
  for (let lag = 1; lag <= maxLag + 1 && lag < data.length; lag++) {
    let sum = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i + lag < data.length; i++) {
      sum += data[i] * data[i + lag];
      energyA += data[i] * data[i];
      energyB += data[i + lag] * data[i + lag];
    }
    correlation[lag] = sum / Math.sqrt(energyA * energyB + 1e-12);
  }

  // The first strong peak after the correlation turns negative is the
  // fundamental, not an octave above it. The scan starts at lag 2 so a high
  // note whose period is close to minLag still shows its first half-period.
  let start = 1;
  for (let lag = 2; lag < maxLag; lag++) {
    if (correlation[lag] < 0 && correlation[lag] < correlation[lag - 1]) {
      start = lag;
      break;
    }
  }

  // Take the first strong local maximum after the negative crossing. The
  // global maximum can sit on a later multiple of the period for a high note.
  const searchFrom = Math.max(minLag, start);
  let bestLag = -1;
  let best = -Infinity;
  for (let lag = searchFrom; lag <= maxLag; lag++) {
    const isPeak =
      correlation[lag] >= correlation[lag - 1] &&
      correlation[lag] >= correlation[lag + 1];
    if (isPeak && correlation[lag] >= 0.5) {
      bestLag = lag;
      best = correlation[lag];
      break;
    }
  }
  if (bestLag === -1) {
    for (let lag = searchFrom; lag <= maxLag; lag++) {
      if (correlation[lag] > best) {
        best = correlation[lag];
        bestLag = lag;
      }
    }
  }
  if (!Number.isFinite(best) || best <= 0) return null;

  const left = correlation[bestLag - 1] ?? best;
  const middle = correlation[bestLag];
  const right = correlation[bestLag + 1] ?? best;
  const denominator = left - 2 * middle + right;
  const delta = denominator === 0 ? 0 : (0.5 * (left - right)) / denominator;
  const lag = bestLag + Math.max(-0.5, Math.min(0.5, delta));
  return sampleRate / lag;
}

function encodeWav(tone, sampleRate, channels, bits) {
  const frames = tone.length;
  const bytesPerSample = bits / 8;
  const dataSize = frames * channels * bytesPerSample;
  const pad = dataSize % 2;
  const bytes = Buffer.alloc(44 + dataSize + pad);

  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(36 + dataSize + pad, 4);
  bytes.write("WAVE", 8, "ascii");
  bytes.write("fmt ", 12, "ascii");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  bytes.writeUInt16LE(channels * bytesPerSample, 32);
  bytes.writeUInt16LE(bits, 34);
  bytes.write("data", 36, "ascii");
  bytes.writeUInt32LE(dataSize, 40);

  let at = 44;
  for (let frame = 0; frame < frames; frame++) {
    const sample = Math.max(-1, Math.min(1, tone[frame]));
    for (let channel = 0; channel < channels; channel++) {
      if (bits === 16) {
        const value =
          sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
        bytes.writeInt16LE(value, at);
        at += 2;
      } else {
        const value =
          sample < 0
            ? Math.round(sample * 0x800000)
            : Math.round(sample * 0x7fffff);
        bytes.writeUInt8(value & 0xff, at);
        bytes.writeUInt8((value >> 8) & 0xff, at + 1);
        bytes.writeUInt8((value >> 16) & 0xff, at + 2);
        at += 3;
      }
    }
  }
  return bytes;
}

function checkExpectations(info, pitch, options) {
  const failures = [];
  if (options.expectRate !== null && info.sampleRate !== options.expectRate)
    failures.push(`rate is ${info.sampleRate}, expected ${options.expectRate}`);
  if (options.expectBits !== null && info.bitsPerSample !== options.expectBits)
    failures.push(
      `bits are ${info.bitsPerSample}, expected ${options.expectBits}`
    );
  if (
    options.expectChannels !== null &&
    info.channels !== options.expectChannels
  )
    failures.push(
      `channels are ${info.channels}, expected ${options.expectChannels}`
    );
  if (options.expectHz !== null) {
    if (pitch === null) failures.push("no pitch could be measured");
    else if (Math.abs(pitch - options.expectHz) > options.toleranceHz)
      failures.push(
        `pitch is ${pitch.toFixed(2)} Hz, expected ${options.expectHz} ± ${options.toleranceHz}`
      );
  }
  if (options.maxPeak !== null) {
    const peak = peakOf(info.channelsData);
    if (peak > options.maxPeak)
      failures.push(`peak is ${peak.toFixed(4)}, above ${options.maxPeak}`);
  }
  return failures;
}

function report(info, pitch) {
  const peak = peakOf(info.channelsData);
  console.log(
    `rate=${info.sampleRate} bits=${info.bitsPerSample} channels=${info.channels} frames=${info.frames} duration=${info.durationSeconds.toFixed(3)}s peak=${peak.toFixed(4)} pitch=${pitch === null ? "n/a" : pitch.toFixed(2)}Hz`
  );
  return peak;
}

function selfTest() {
  const sampleRate = 48000;
  const frames = sampleRate;

  const directory = mkdtempSync(path.join(tmpdir(), "minimoog-check-"));
  try {
    for (const [channels, bits, frequency] of [
      [1, 16, 440],
      [2, 24, 440],
      [2, 24, 2093],
    ]) {
      const tone = new Float32Array(frames);
      for (let i = 0; i < frames; i++)
        tone[i] = 0.5 * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
      const file = path.join(
        directory,
        `self-${bits}-${channels}-${frequency}.wav`
      );
      writeFileSync(file, encodeWav(tone, sampleRate, channels, bits));
      const bytes = readFileSync(file);
      const info = readWav(bytes);
      const pitch = detectPitch(info.channelsData, info.sampleRate);
      const failures = checkExpectations(info, pitch, {
        expectRate: 48000,
        expectBits: bits,
        expectChannels: channels,
        expectHz: frequency,
        toleranceHz: 1,
        maxPeak: 0.999,
      });
      if (failures.length)
        throw new Error(
          `self-test failed for ${bits}-bit/${channels} channel at ${frequency} Hz: ${failures.join("; ")}`
        );
      if (info.frames !== frames)
        throw new Error(
          `self-test read ${info.frames} frames, expected ${frames}`
        );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  console.log(
    "self-test ok: 16-bit mono and 24-bit stereo at 440 Hz, and 24-bit stereo at 2093 Hz, 48000 Hz, not clipped"
  );
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error((error).message);
    usage();
    process.exit(2);
  }

  if (options.help) {
    usage();
    return;
  }
  if (options.selfTest) {
    selfTest();
    return;
  }
  if (!options.file) {
    usage();
    process.exit(2);
  }

  const bytes = readFileSync(options.file);
  const info = readWav(bytes);
  const pitch = detectPitch(info.channelsData, info.sampleRate);
  report(info, pitch);

  const failures = checkExpectations(info, pitch, options);
  if (failures.length) {
    for (const failure of failures) console.error(`FAIL: ${failure}`);
    process.exit(1);
  }
}

main();
