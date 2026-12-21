# Recording

The Minimoog can save what it plays as a WAV file: a **Record** button in the
top bar for you, and three MCP tools for an AI (`start_recording`,
`stop_recording`, `record_notes`).

A finished file is always **48 kHz PCM**, **24-bit** by default, with a **16-bit**
option. It is trimmed at both ends before it is saved.

## The Record button

The button is the first control in the top bar. It works in the normal app and
in the dev build; only the MCP tools are development-only.

1. Click the page once to start audio, then press **Record**. The light turns
   red and the timer starts.
2. Play the synth. Press **Stop** when you are done.
3. The browser downloads `minimoog_YYYY-MM-DD_HH-mm-ss.wav` (local time).

The button shows `Starting...` and `Saving...` while it works. If the take is
silent, or the browser has no AudioWorklet, it shows a clear error and the synth
keeps working. A take stops itself after **5 minutes**; that take is downloaded
exactly once, like a normal Stop.

The recorder copies the **final mix**, so it records exactly what you hear —
effects included. If the main output is muted or the synth is off, the file is
silent (the take is refused rather than saved as an empty file).

## The AI tools

| Tool              | What it does                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `start_recording` | Start a free take. Optional `channels`, `bitDepth`, `outputPath`.    |
| `stop_recording`  | Stop the current take, write it, return the path and file details.  |
| `record_notes`    | Record a note sequence, save it and return the path.                |

`record_notes` takes the same `steps` as `play_notes` plus an optional
`releaseMs` (default 3000, max 20000) so the release tail is kept. A sequence
is still limited to 60 s of notes; the release sits outside that check, so one
file is at most about 80 s. The 5-minute cap applies only to free takes.

```json
{
  "steps": [{ "note": "A4", "ms": 1000 }],
  "channels": 2,
  "bitDepth": 24,
  "releaseMs": 3000
}
```

`start_recording` returns the exact absolute path it chose before the take
starts. `stop_recording` and `record_notes` return `path`, `bytes`,
`durationSeconds`, `sampleRate`, `channels` and `bitsPerSample` read from the
written header.

Only one recording runs at a time. While the AI owns a take the button shows
the red light and timer but is disabled and says "Recording started by the AI".
While you own a take, `start_recording` is refused. A second `start_recording`
or `record_notes` during a start is refused without touching the first.
`stop_recording` never cuts a `record_notes` take: use `stop_all_notes` to end
the phrase, and `record_notes` saves its own file.

If a `record_notes` phrase fails partway, the partial take is still saved and
the error names the saved path. If the save also fails, the note error is kept
and the save error is appended.

## Where files go

- The AI's files go to `<repo>/recordings/` by default, whatever folder the
  server was started from. The folder is created when first needed.
- An explicit `outputPath` must be an **absolute** path ending in `.wav`. A
  relative path, a folder or another extension is refused before recording
  starts. A missing parent folder is created. Naming the same file twice
  overwrites it; automatic names get `_2`, `_3` instead.
- The server writes to a temporary file in the destination folder and renames
  it into place, so a failed write never leaves a half-written `.wav`.
- `recordings/` is git-ignored.

## Safety

- The MCP side stays development-only: the page connects only with `?ai` in a
  dev build, the server listens on `127.0.0.1` only and accepts only localhost
  pages. See [AI Control](ai-control.md).
- The AI names a path, so it can write under that absolute path on your
  machine. It only writes `.wav` files and logs the path it used.
- The page never chooses a path and never sends a path to the server.

## The exact A4 check

1. `node scripts/check-recording.mjs --self-test` (must exit 0). This
   synthesizes 16-bit mono and 24-bit stereo 440 Hz WAVs plus a 24-bit stereo
   2093 Hz high-note case, all at 48 kHz, and checks each one, so a broken
   header reader or pitch detector cannot make the real check lie.
2. `npm run dev`, open `http://localhost:5173/?ai`, click the page once.
3. `load_preset { "id": "starter-preset" }`, then
   `set_params { "glideOn": false, "mainVolume": 8, "filterCutoff": 5,
   "delay.enabled": false, "reverb.enabled": false }`.
4. `record_notes { "steps": [{ "note": "A4", "ms": 1000 }], "bitDepth": 24,
   "channels": 2, "releaseMs": 3000 }`.
5. `node scripts/check-recording.mjs <returned path> --expect-hz 220
   --tolerance-hz 5 --expect-bits 24 --expect-rate 48000 --expect-channels 2`

**Why 220 Hz and not 440:** this fork maps the 8' range to a 0.5 multiplier
(`src/components/OscillatorBank/audio/baseOscillator.ts` calls it "Authentic
Minimoog tuning - one octave lower than standard"), so A4 plays one octave
below standard. The check proves the file matches the pitch the synth actually
plays; a recording that doubled or halved it would fail.

The checker prints one line and exits 1 on any mismatch:

```
rate=48000 bits=24 channels=2 frames=... duration=...s peak=... pitch=220.0Hz
```

It supports `--max-peak 0.999` to fail a clipped take and reads 16- and 24-bit
PCM. `npm run check:recording -- --self-test` is the same command.

## How it works

The recorder taps `masterGain`, the final mix, through an AudioWorklet
(`public/audio/audio-processors/pcm-recorder-processor.js`). The worklet copies
the mix into float blocks and sends them to the page; the extra output is
silent, so the normal speaker path is unchanged. At Stop the page trims the
leading and trailing silence (10 ms pre-roll, 100 ms tail pad, -60 dBFS gate),
converts linearly to 48 kHz if the browser runs at another rate, and packs the
WAV. Nothing is loaded and no node exists until the first Record.
