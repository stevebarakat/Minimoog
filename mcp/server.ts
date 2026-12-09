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
  type BridgeRequest,
  type BridgeResponse,
} from "../src/aiBridge/protocol.ts";

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
type Request = WithoutId<BridgeRequest>;

const PORT = Number(process.env.MINIMOOG_AI_PORT) || DEFAULT_BRIDGE_PORT;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_SEQUENCE_MS = 60000;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

let page: WebSocket | null = null;
let nextId = 1;
let playGeneration = 0;
const pending = new Map<number, (response: BridgeResponse) => void>();

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: PORT,
  verifyClient: ({ origin }: { origin?: string }) => LOCAL_ORIGIN.test(origin ?? ""),
});

wss.on("connection", (socket) => {
  page?.close(REPLACED_CLOSE_CODE);
  page = socket;
  console.error("Minimoog page connected");
  socket.on("message", (data) => {
    try {
      const response = JSON.parse(String(data)) as BridgeResponse;
      pending.get(response.id)?.(response);
      pending.delete(response.id);
    } catch {
      console.error("Ignored a bad message from the page");
    }
  });
  socket.on("close", () => {
    if (page === socket) page = null;
  });
});

let startError: string | null = null;

wss.on("error", (error) => {
  startError = `Minimoog AI bridge could not start: ${error.message}. Is another copy running? Set MINIMOOG_AI_PORT to use another port.`;
  console.error(startError);
});

wss.on("listening", () =>
  console.error(`Minimoog AI bridge on ws://127.0.0.1:${PORT}`)
);

function send(request: Request): Promise<unknown> {
  const socket = page;
  if (startError) return Promise.reject(new Error(startError));
  if (!socket)
    return Promise.reject(
      new Error(
        `No Minimoog page connected. Open the dev page with ?ai in the URL, e.g. http://localhost:5173/?ai`
      )
    );
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("The page did not answer in time"));
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, (response) => {
      clearTimeout(timer);
      if (response.ok) resolve(response.result);
      else reject(new Error(response.error));
    });
    socket.send(JSON.stringify({ ...request, id }));
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function call(request: Request) {
  try {
    const result = await send(request);
    return {
      content: [
        { type: "text" as const, text: JSON.stringify(result ?? "ok", null, 2) },
      ],
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: (error as Error).message }],
    };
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

const server = new McpServer({ name: "minimoog", version: "0.1.0" });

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
    inputSchema: {
      steps: z
        .array(
          z.object({
            note: z.union([z.string(), z.number(), z.null()]),
            ms: z.number().min(10).max(10000),
            gapMs: z
              .number()
              .min(0)
              .max(2000)
              .optional()
              .describe("Silence after the note, default 20"),
          })
        )
        .min(1)
        .max(256),
    },
  },
  async ({ steps }) => {
    let midiSteps;
    try {
      midiSteps = steps.map((step) => ({
        ...step,
        midi: step.note === null ? null : noteToMidi(step.note),
      }));
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: (error as Error).message }],
      };
    }
    const total = midiSteps.reduce(
      (sum, step) => sum + step.ms + (step.gapMs ?? 20),
      0
    );
    if (total > MAX_SEQUENCE_MS)
      return {
        isError: true,
        content: [
          { type: "text" as const, text: `Sequence is ${total} ms, max is ${MAX_SEQUENCE_MS}` },
        ],
      };
    const generation = ++playGeneration;
    await send({ type: "allNotesOff" }).catch(() => undefined);
    try {
      for (const step of midiSteps) {
        if (generation !== playGeneration) break;
        if (step.midi !== null) await send({ type: "noteOn", midi: step.midi });
        await sleep(step.ms);
        if (generation !== playGeneration) break;
        if (step.midi !== null) await send({ type: "noteOff", midi: step.midi });
        await sleep(step.gapMs ?? 20);
      }
    } catch (error) {
      await send({ type: "allNotesOff" }).catch(() => undefined);
      return {
        isError: true,
        content: [{ type: "text" as const, text: (error as Error).message }],
      };
    }
    const stopped = generation !== playGeneration;
    return {
      content: [
        {
          type: "text" as const,
          text: stopped ? "Stopped early" : `Played ${steps.length} steps`,
        },
      ],
    };
  }
);

server.registerTool(
  "stop_all_notes",
  { description: "Stop any playing sequence and silence every note." },
  () => {
    playGeneration++;
    return call({ type: "allNotesOff" });
  }
);

await server.connect(new StdioServerTransport());
process.stdin.on("end", () => process.exit(0));
