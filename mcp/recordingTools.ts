import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { noteToMidi } from "../src/aiBridge/protocol.ts";
import type { BridgeRecorderStatus } from "../src/aiBridge/protocol.ts";
import { resolveTarget, writeRecording } from "./recordings.ts";
import type { SavedRecording } from "./recordings.ts";
import type { NoteStep } from "./sequence.ts";

export const MAX_SEQUENCE_MS = 60_000;

export const CHANNELS = z.union([z.literal(1), z.literal(2)]).default(2);
export const BIT_DEPTH = z.union([z.literal(16), z.literal(24)]).default(24);
const OUTPUT_PATH = z
  .string()
  .optional()
  .describe(
    "Optional absolute .wav file path. A relative path, a folder or another extension is refused."
  );
export const RELEASE_MS = z
  .number()
  .int()
  .min(0)
  .max(20000)
  .default(3000)
  .describe("Silence kept after the sequence so the release tail is captured");

export const noteStepSchema = z.object({
  note: z.union([z.string(), z.number(), z.null()]),
  ms: z.number().min(10).max(10000),
  gapMs: z
    .number()
    .min(0)
    .max(2000)
    .optional()
    .describe("Silence after the note, default 20"),
});

export const noteStepsSchema = z.array(noteStepSchema).min(1).max(256);

export type RecordingToolBridge = {
  start: (options: {
    channels: 1 | 2;
    bitDepth: 16 | 24;
    deferCapture?: boolean;
  }) => Promise<unknown>;
  begin: () => Promise<unknown>;
  stop: () => Promise<{ wav: Uint8Array; requestId: number }>;
  playSequence: (
    steps: NoteStep[],
    generation: number
  ) => Promise<{ played: number; stopped: boolean }>;
  cancelSequence: () => Promise<number>;
  cancelPlayback: () => void;
  recorderStatus: () => Promise<BridgeRecorderStatus>;
  isConnected: () => boolean;
  notifySaved: (id: number, path: string) => void;
  notifySaveFailed: (id: number, error: string) => void;
};

export type RecordingTake = {
  target: string;
  startedAt: number;
  kind: "start" | "notes";
  finished: boolean;
  saving: boolean;
};

export type RecordingBusy = {
  starting: boolean;
  kind: "start" | "notes" | null;
  finished: boolean;
  saving: boolean;
};

export type PlayNotesPage = BridgeRecorderStatus;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function text(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
      },
    ],
  };
}

function failure(error: unknown) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message(error) }],
  };
}

function savedDetails(saved: SavedRecording) {
  return {
    path: saved.path,
    bytes: saved.byteLength,
    durationSeconds: saved.durationSeconds,
    sampleRate: saved.sampleRate,
    channels: saved.channels,
    bitsPerSample: saved.bitsPerSample,
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Refuses play_notes when a take has ended or the page is recording from the
 * button, before anything is cancelled or silenced. Only an active AI start
 * take and an idle page are allowed.
 */
export function playNotesRefusal(
  busy: RecordingBusy,
  page: PlayNotesPage | null
): string | null {
  if (busy.starting) return "A recording is starting; try again in a moment.";
  if (busy.kind === "notes")
    return "A record_notes take is in progress; it saves through its own result.";
  if (busy.saving) return "A recording is being saved; try again in a moment.";
  if (busy.finished)
    return "A finished recording is waiting to be saved; call stop_recording first.";
  if (!page)
    return "The recorder state is unavailable; try again in a moment.";
  if (page.status === "starting")
    return "The page is starting a recording; try again in a moment.";
  if (page.status === "saving")
    return "The page is saving a recording; try again in a moment.";
  if (page.status === "finished")
    return "The page is holding a finished recording; call stop_recording first.";
  if (page.status === "recording" && page.owner !== "ai")
    return "The page is recording from the Record button; stop it before playing notes.";
  return null;
}

/**
 * Adds start_recording, stop_recording and record_notes. One take runs at a
 * time; a starting lock with an owner token and a session epoch makes two
 * calls during the first start impossible and keeps a replaced page from
 * clearing a newer lock.
 */
export function registerRecordingTools(
  server: McpServer,
  bridge: RecordingToolBridge,
  defaultDir: string
): { resetCurrent: (reason: string) => void; isBusy: () => RecordingBusy } {
  let sessionEpoch = 0;
  let nextToken = 1;
  let starting: { token: number } | null = null;
  let current: RecordingTake | null = null;

  function resetCurrent(reason: string): void {
    void reason;
    sessionEpoch++;
    bridge.cancelPlayback();
    starting = null;
    current = null;
  }

  function isBusy(): RecordingBusy {
    return {
      starting: starting !== null,
      kind: current?.kind ?? null,
      finished: current?.finished ?? false,
      saving: current?.saving ?? false,
    };
  }

  async function pageStatus(): Promise<BridgeRecorderStatus | null> {
    try {
      return await bridge.recorderStatus();
    } catch {
      return null;
    }
  }

  // A page-initiated stop (the five-minute cap) can fail and clear the page's
  // take without telling the server. Before refusing a new take, check whether
  // the page still owns one; clear only an idle, errored or detached page. A
  // failed probe must not throw away a live take.
  async function reconcileCurrent(): Promise<string | null> {
    if (!current || current.saving || starting) return null;
    const page = await pageStatus();
    if (!page)
      return "Could not check the recorder state; try again in a moment.";
    if (!page.attached || page.status === "idle" || page.status === "error")
      resetCurrent("the page stopped outside the tool");
    return null;
  }

  server.registerTool(
    "start_recording",
    {
      description:
        "Start recording the synth's final mix. The file is saved to recordings/ unless an absolute .wav outputPath is given. Call stop_recording to finish it. Max 5 minutes.",
      inputSchema: {
        channels: CHANNELS,
        bitDepth: BIT_DEPTH,
        outputPath: OUTPUT_PATH,
      },
    },
    async ({ channels, bitDepth, outputPath }) => {
      const probeError = await reconcileCurrent();
      if (probeError) return failure(probeError);
      if (starting || current)
        return failure(
          "A recording is already in progress. Stop it before starting another."
        );

      const token = nextToken++;
      const epoch = sessionEpoch;
      starting = { token };

      let target: string | null = null;
      try {
        target = await resolveTarget({ outputPath, defaultDir });
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting."
          );
        await bridge.start({
          channels: channels ?? 2,
          bitDepth: bitDepth ?? 24,
          deferCapture: false,
        });
        if (!bridge.isConnected())
          throw new Error(
            "The Minimoog page disconnected while the recording was starting."
          );
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting; nothing was saved."
          );
      } catch (error) {
        const page = await pageStatus();
        if (
          target &&
          sessionEpoch === epoch &&
          bridge.isConnected() &&
          page?.owner === "ai" &&
          (page.status === "starting" ||
            page.status === "recording" ||
            page.status === "finished")
        ) {
          // The page claimed the take even though its reply timed out. Adopt
          // it so the AI can stop and save it instead of orphaning it.
          if (starting?.token === token) starting = null;
          current = {
            target,
            startedAt: Date.now(),
            kind: "start",
            finished: page.status === "finished",
            saving: false,
          };
          return text({
            recording: true,
            target,
            channels: channels ?? 2,
            bitDepth: bitDepth ?? 24,
            fileSampleRate: 48000,
          });
        }
        if (starting?.token === token) starting = null;
        return failure(error);
      }

      if (starting?.token === token) starting = null;
      current = {
        target,
        startedAt: Date.now(),
        kind: "start",
        finished: false,
        saving: false,
      };
      return text({
        recording: true,
        target,
        channels: channels ?? 2,
        bitDepth: bitDepth ?? 24,
        fileSampleRate: 48000,
      });
    }
  );

  server.registerTool(
    "stop_recording",
    {
      description:
        "Stop the current recording, save the WAV and return its absolute path and file details.",
    },
    async () => {
      if (!current) return failure("Nothing is recording.");
      if (current.saving)
        return failure("The recording is already being saved.");
      if (current.kind === "notes" && !(current.finished && !current.saving))
        return failure(
          "A record_notes take is in progress. Use stop_all_notes to end it; record_notes saves its own file."
        );

      const take = current;
      const epoch = sessionEpoch;
      take.saving = true;

      let stopped: { wav: Uint8Array; requestId: number };
      try {
        stopped = await bridge.stop();
      } catch (error) {
        let page: BridgeRecorderStatus | null = null;
        try {
          page = await bridge.recorderStatus();
        } catch {
          page = null;
        }
        if (sessionEpoch === epoch && current === take) {
          take.saving = false;
          if (
            page === null ||
            (page.attached &&
              page.status !== "idle" &&
              page.status !== "error")
          ) {
            // The page still owns the take (or the probe failed while it was
            // busy encoding); retry with stop_recording instead of losing it.
            if (take.kind === "notes") take.finished = true;
          } else {
            current = null;
          }
        }
        return failure(error);
      }

      if (sessionEpoch !== epoch || current !== take)
        return failure(
          "The Minimoog page changed while the recording was stopping; the take was discarded."
        );

      try {
        const saved = await writeRecording(take.target, stopped.wav);
        if (sessionEpoch === epoch && current === take) current = null;
        console.error(`Recording saved to ${saved.path}`);
        try {
          bridge.notifySaved(stopped.requestId, saved.path);
        } catch {
          // A saved file is still saved even if the page has gone.
        }
        return text(savedDetails(saved));
      } catch (error) {
        if (sessionEpoch === epoch && current === take) {
          take.saving = false;
          // The WAV exists and the failure was the write; keep it for a retry.
          if (take.kind === "notes") take.finished = true;
          try {
            bridge.notifySaveFailed(stopped.requestId, message(error));
          } catch {
            // Best effort.
          }
        }
        return failure(error);
      }
    }
  );

  server.registerTool(
    "record_notes",
    {
      description:
        "Record a monophonic note sequence and save it as a WAV, then return the path. releaseMs keeps the tail (default 3000). Max 60 s of notes plus the release.",
      inputSchema: {
        steps: noteStepsSchema,
        channels: CHANNELS,
        bitDepth: BIT_DEPTH,
        outputPath: OUTPUT_PATH,
        releaseMs: RELEASE_MS,
      },
    },
    async ({ steps, channels, bitDepth, outputPath, releaseMs }) => {
      const probeError = await reconcileCurrent();
      if (probeError) return failure(probeError);
      if (starting || current)
        return failure(
          "A recording is already in progress. Stop it before recording a phrase."
        );

      let midiSteps: NoteStep[];
      try {
        midiSteps = steps.map((step) => ({
          midi: step.note === null ? null : noteToMidi(step.note),
          ms: step.ms,
          gapMs: step.gapMs,
        }));
      } catch (error) {
        return failure(error);
      }
      const total = midiSteps.reduce(
        (sum, step) => sum + step.ms + (step.gapMs ?? 20),
        0
      );
      if (total > MAX_SEQUENCE_MS)
        return failure(
          `Sequence is ${total} ms, max is ${MAX_SEQUENCE_MS}`
        );

      const token = nextToken++;
      const epoch = sessionEpoch;
      starting = { token };

      const take: RecordingTake = {
        target: "",
        startedAt: 0,
        kind: "notes",
        finished: false,
        saving: false,
      };

      // The page claims the take in deferred mode before anything is silenced.
      try {
        take.target = await resolveTarget({ outputPath, defaultDir });
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting."
          );
        await bridge.start({
          channels: channels ?? 2,
          bitDepth: bitDepth ?? 24,
          deferCapture: true,
        });
        if (!bridge.isConnected())
          throw new Error(
            "The Minimoog page disconnected while the recording was starting."
          );
      } catch (error) {
        const page = await pageStatus();
        if (
          take.target &&
          sessionEpoch === epoch &&
          bridge.isConnected() &&
          page?.owner === "ai" &&
          (page.status === "starting" ||
            page.status === "recording" ||
            page.status === "finished")
        ) {
          // The deferred claim arrived after a timed-out reply; carry on so
          // the take is begun, played and saved instead of orphaned.
        } else {
          if (starting?.token === token) starting = null;
          return failure(error);
        }
      }

      let generation: number;
      try {
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting."
          );
        generation = await bridge.cancelSequence();
        await sleep(250);
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting."
          );
        await bridge.begin();
        if (sessionEpoch !== epoch)
          throw new Error(
            "The Minimoog page changed while the recording was starting."
          );
      } catch (error) {
        const page = await pageStatus();
        if (
          sessionEpoch === epoch &&
          bridge.isConnected() &&
          page?.owner === "ai" &&
          (page.status === "recording" || page.status === "finished")
        ) {
          const stopped = await bridge.stop().catch(() => null);
          if (stopped && sessionEpoch === epoch) {
            try {
              const saved = await writeRecording(take.target, stopped.wav);
              if (starting?.token === token) starting = null;
              current = null;
              try {
                bridge.notifySaved(stopped.requestId, saved.path);
              } catch {
                // Best effort.
              }
              return text({
                ...savedDetails(saved),
                notesPlayed: 0,
                stoppedEarly: true,
              });
            } catch (saveError) {
              if (starting?.token === token) starting = null;
              current = take;
              take.finished = true;
              take.saving = false;
              try {
                bridge.notifySaveFailed(stopped.requestId, message(saveError));
              } catch {
                // Best effort.
              }
              return failure(saveError);
            }
          }
        }
        if (sessionEpoch === epoch)
          await bridge.stop().catch(() => undefined);
        if (starting?.token === token) starting = null;
        if (sessionEpoch === epoch) current = null;
        return failure(error);
      }

      take.startedAt = Date.now();
      if (starting?.token === token) starting = null;
      current = take;

      let played = 0;
      let stoppedEarly = false;
      let noteError: Error | null = null;
      try {
        const result = await bridge.playSequence(midiSteps, generation);
        played = result.played;
        stoppedEarly = result.stopped;
      } catch (error) {
        noteError = error instanceof Error ? error : new Error(String(error));
      }

      await sleep(releaseMs ?? 3000);

      if (sessionEpoch !== epoch || current !== take) {
        if (noteError)
          return failure(
            `${noteError.message}; the Minimoog page changed and the take was discarded.`
          );
        return failure(
          "The Minimoog page changed while the recording was playing; the take was discarded."
        );
      }

      take.saving = true;
      let stopped: { wav: Uint8Array; requestId: number };
      try {
        stopped = await bridge.stop();
      } catch (error) {
        let page: BridgeRecorderStatus | null = null;
        try {
          page = await bridge.recorderStatus();
        } catch {
          page = null;
        }
        if (sessionEpoch === epoch && current === take) {
          take.saving = false;
          if (
            page === null ||
            (page.attached &&
              page.status !== "idle" &&
              page.status !== "error")
          ) {
            take.finished = true;
          } else {
            current = null;
          }
        }
        if (noteError)
          return failure(
            `${noteError.message}; the recording did not save: ${message(error)}`
          );
        return failure(error);
      }

      if (sessionEpoch !== epoch || current !== take) {
        if (noteError)
          return failure(
            `${noteError.message}; the Minimoog page changed and the take was discarded.`
          );
        return failure(
          "The Minimoog page changed while the recording was stopping; the take was discarded."
        );
      }

      try {
        const saved = await writeRecording(take.target, stopped.wav);
        if (sessionEpoch === epoch && current === take) current = null;
        console.error(`Recording saved to ${saved.path}`);
        try {
          bridge.notifySaved(stopped.requestId, saved.path);
        } catch {
          // Best effort.
        }
        if (noteError)
          return failure(
            `${noteError.message}; the recording was saved to ${saved.path}`
          );
        return text({
          ...savedDetails(saved),
          notesPlayed: played,
          stoppedEarly,
        });
      } catch (error) {
        if (sessionEpoch === epoch && current === take) {
          take.saving = false;
          take.finished = true;
          try {
            bridge.notifySaveFailed(stopped.requestId, message(error));
          } catch {
            // Best effort.
          }
        }
        if (noteError)
          return failure(
            `${noteError.message}; the recording could not be saved: ${message(error)}`
          );
        return failure(error);
      }
    }
  );

  return { resetCurrent, isBusy };
}
