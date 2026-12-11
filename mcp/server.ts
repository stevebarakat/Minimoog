import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import {
  DEFAULT_BRIDGE_PORT,
  PARAMS,
  REPLACED_CLOSE_CODE,
  noteToMidi,
  validateParam,
} from "../src/aiBridge/protocol.ts";
import {
  createBridge,
  NO_PAGE_MESSAGE,
  type PageRequest,
} from "./bridge.ts";
import { createUploadCollector } from "./upload.ts";
import { playSequence } from "./sequence.ts";
import { RECORDINGS_DIR } from "./recordings.ts";
import {
  MAX_SEQUENCE_MS,
  noteStepsSchema,
  playNotesRefusal,
  registerRecordingTools,
} from "./recordingTools.ts";
import type { PlayNotesPage } from "./recordingTools.ts";

const PORT = Number(process.env.MINIMOOG_AI_PORT) || DEFAULT_BRIDGE_PORT;
const REQUEST_TIMEOUT_MS = 5000;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

let page: WebSocket | null = null;
let startError: string | null = null;

const collector = createUploadCollector();
const bridge = createBridge({
  getSocket: () => page,
  getStartError: () => startError,
  collector,
  defaultTimeoutMs: REQUEST_TIMEOUT_MS,
});

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: PORT,
  verifyClient: ({ origin }: { origin?: string }) => LOCAL_ORIGIN.test(origin ?? ""),
});

const server = new McpServer({ name: "minimoog", version: "0.1.0" });

const recordingTools = registerRecordingTools(
  server,
  {
    start: (options) => bridge.startRecording(options),
    begin: () => bridge.beginRecording(),
    stop: () => bridge.stopRecording(),
    playSequence: (steps, generation) =>
      playSequence(steps, {
        send: (request) => bridge.send(request),
        sleep,
        cancelled: () => bridge.isCancelled(generation),
      }),
    cancelSequence: () => bridge.cancelSequence(),
    cancelPlayback: () => bridge.cancelPlayback(),
    recorderStatus: () => bridge.recorderStatus(),
    isConnected: () => bridge.isConnected(),
    notifySaved: (id, path) => bridge.notifySaved(id, path),
    notifySaveFailed: (id, error) => bridge.notifySaveFailed(id, error),
  },
  RECORDINGS_DIR
);

wss.on("connection", (socket) => {
  if (page && page !== socket) {
    const replaced = page;
    bridge.handleClose(replaced);
    page = socket;
    replaced.close(REPLACED_CLOSE_CODE);
    recordingTools.resetCurrent("page replaced");
  } else {
    page = socket;
  }
  console.error("Minimoog page connected");
  socket.on("message", (data, isBinary) => {
    bridge.handleMessage(socket, data, isBinary);
  });
  socket.on("close", () => {
    bridge.handleClose(socket);
    if (page === socket) {
      page = null;
      recordingTools.resetCurrent("page closed");
    }
  });
});

wss.on("error", (error) => {
  startError = `Minimoog AI bridge could not start: ${error.message}. Is another copy running? Set MINIMOOG_AI_PORT to use another port.`;
  console.error(startError);
});

wss.on("listening", () =>
  console.error(`Minimoog AI bridge on ws://127.0.0.1:${PORT}`)
);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function text(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
  };
}

function json(value: unknown) {
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(value, null, 2) },
    ],
  };
}

function failure(error: unknown) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: error instanceof Error ? error.message : String(error),
      },
    ],
  };
}

async function call(request: PageRequest) {
  try {
    const result = await bridge.send(request);
    return json(result ?? "ok");
  } catch (error) {
    return failure(error);
  }
}

function describeParams() {
  return Object.entries(PARAMS)
    .map(([name, spec]) =>
      spec.kind === "number"
        ? `${name}: ${spec.min}..${spec.max}`
        : spec.kind === "boolean"
          ? `${name}: true/false`
          : `${name}: ${spec.values.join("|")}`
    )
    .join("\n");
}

server.registerTool(
  "get_synth_state",
  {
    description:
      "Read every knob and switch of the Minimoog, the note now playing, and whether audio is on.",
  },
  () => call({ type: "getState" })
);

server.registerTool(
  "set_params",
  {
    description: `Set one or more knobs or switches. Values are checked against these ranges:\n${describeParams()}`,
    inputSchema: {
      params: z
        .record(z.string(), z.union([z.number(), z.boolean(), z.string()]))
        .describe('Example: {"filterCutoff": -1.5, "filterEmphasis": 6}'),
    },
  },
  ({ params }) => {
    const errors = Object.entries(params)
      .map(([name, value]) => validateParam(name, value))
      .filter(Boolean);
    if (errors.length)
      return {
        isError: true,
        content: [{ type: "text" as const, text: errors.join("\n") }],
      };
    return call({ type: "setParams", params });
  }
);

server.registerTool(
  "list_presets",
  { description: "List the built-in presets with their ids." },
  () => call({ type: "listPresets" })
);

server.registerTool(
  "load_preset",
  {
    description: "Load a built-in preset by id (see list_presets).",
    inputSchema: { id: z.string() },
  },
  ({ id }) => call({ type: "loadPreset", presetId: id })
);

server.registerTool(
  "play_notes",
  {
    description:
      "Play a short monophonic sequence and wait until it ends. Each step is a note (name like C4, F#3, Bb2, or MIDI number) or null for a rest, with a length in ms. Max 60 s in total.",
    inputSchema: { steps: noteStepsSchema },
  },
  async ({ steps }) => {
    let midiSteps;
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
      return failure(`Sequence is ${total} ms, max is ${MAX_SEQUENCE_MS}`);

    let pageStatus: PlayNotesPage;
    try {
      pageStatus = await bridge.recorderStatus();
    } catch (error) {
      return failure(error);
    }
    // Read the server-side state after the page round trip so a record_notes
    // that started during it is not missed.
    const busy = recordingTools.isBusy();
    const refusal = playNotesRefusal(busy, pageStatus);
    if (refusal) return failure(refusal);

    const generation = await bridge.cancelSequence();
    try {
      const { played, stopped } = await playSequence(midiSteps, {
        send: (request) => bridge.send(request),
        sleep,
        cancelled: () => bridge.isCancelled(generation),
      });
      return text(stopped ? "Stopped early" : `Played ${played} steps`);
    } catch (error) {
      await bridge.send({ type: "allNotesOff" }).catch(() => undefined);
      return failure(error);
    }
  }
);

server.registerTool(
  "stop_all_notes",
  { description: "Stop any playing sequence and silence every note." },
  async () => {
    if (startError) return failure(new Error(startError));
    if (!bridge.isConnected()) return failure(new Error(NO_PAGE_MESSAGE));
    await bridge.cancelSequence();
    return json("ok");
  }
);

await server.connect(new StdioServerTransport());
process.stdin.on("end", () => process.exit(0));
