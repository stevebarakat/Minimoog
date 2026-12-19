import { useEffect, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import type { SynthActions, OscillatorState } from "@/store/types/synth";
import { presets, getPresetById } from "@/data/presets";
import { convertPresetToStoreFormat } from "@/utils/presetConversionUtils";
import {
  DEFAULT_BRIDGE_PORT,
  REPLACED_CLOSE_CODE,
  noteToMidi,
  readParams,
  validateParam,
  type BridgeRequest,
  type BridgeResponse,
  type ParamValue,
} from "./protocol";
import {
  abortAiTake,
  confirmSaved,
  handleRecordingRequest,
  isRecordingRequest,
  saveFailed,
} from "./recordingBridge";

type MidiHandler = (event: { data: Uint8Array }) => void;

const RECONNECT_MS = 2000;
const NOTE_ON = 0x90;
const UPLOAD_CHUNK_BYTES = 256 * 1024;
const UPLOAD_HIGH_WATER_BYTES = 4 * 1024 * 1024;
const UPLOAD_DEADLINE_MS = 60_000;
const SOCKET_OPEN = 1;

type WavSocket = {
  bufferedAmount: number;
  readyState: number;
  send: (data: Uint8Array) => void;
};

/**
 * Sends the finished WAV as raw 256 KiB binary frames, waiting while the
 * socket is backed up so a long take does not balloon browser memory. The
 * JSON reply that follows is the server's end marker.
 */
export async function sendWavBytes(
  ws: WavSocket,
  bytes: Uint8Array
): Promise<void> {
  const deadline = Date.now() + UPLOAD_DEADLINE_MS;
  for (
    let offset = 0;
    offset < bytes.length;
    offset += UPLOAD_CHUNK_BYTES
  ) {
    while (ws.bufferedAmount > UPLOAD_HIGH_WATER_BYTES) {
      if (ws.readyState !== SOCKET_OPEN)
        throw new Error("The AI link closed while sending the recording.");
      if (Date.now() > deadline)
        throw new Error("The recording took too long to send.");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    if (ws.readyState !== SOCKET_OPEN)
      throw new Error("The AI link closed while sending the recording.");
    ws.send(
      bytes.subarray(
        offset,
        Math.min(offset + UPLOAD_CHUNK_BYTES, bytes.length)
      )
    );
  }
}

export function applyParam(
  actions: SynthActions,
  name: string,
  value: ParamValue
): void {
  const error = validateParam(name, value);
  if (error) throw new Error(error);
  const [head, field, leaf] = name.split(".");
  const num = value as number;
  const bool = value as boolean;
  if (head.startsWith("oscillator") && field) {
    const setter = {
      oscillator1: actions.setOscillator1,
      oscillator2: actions.setOscillator2,
      oscillator3: actions.setOscillator3,
    }[head as "oscillator1" | "oscillator2" | "oscillator3"];
    setter({ [field]: value } as Partial<OscillatorState>);
    return;
  }
  if (head === "mixer") return actions.setMixerNoise({ [leaf]: value });
  if (head === "delay") return actions.setDelay({ [field]: value });
  if (head === "reverb") return actions.setReverb({ [field]: value });
  const envelope = /^(filter|loudness)(Attack|Decay|Sustain)$/.exec(head);
  if (envelope) {
    const env = { [envelope[2].toLowerCase()]: num };
    return envelope[1] === "filter"
      ? actions.setFilterEnvelope(env)
      : actions.setLoudnessEnvelope(env);
  }
  const simple: Record<string, () => void> = {
    masterTune: () => actions.setMasterTune(num),
    glideOn: () => actions.setGlideOn(bool),
    glideTime: () => actions.setGlideTime(num),
    modMix: () => actions.setModMix(num),
    oscillatorModulationOn: () => actions.setOscillatorModulationOn(bool),
    osc3Control: () => actions.setOsc3Control(bool),
    osc3FilterEgSwitch: () => actions.setOsc3FilterEgSwitch(bool),
    noiseLfoSwitch: () => actions.setNoiseLfoSwitch(bool),
    lfoRate: () => actions.setLfoRate(num),
    lfoWaveform: () => actions.setLfoWaveform(value as "triangle" | "square"),
    filterCutoff: () => actions.setFilterCutoff(num),
    filterEmphasis: () => actions.setFilterEmphasis(num),
    filterContourAmount: () => actions.setFilterContourAmount(num),
    filterModulationOn: () => actions.setFilterModulationOn(bool),
    keyboardControl1: () => actions.setKeyboardControl1(bool),
    keyboardControl2: () => actions.setKeyboardControl2(bool),
    decaySwitchOn: () => actions.setDecaySwitchOn(bool),
    mainVolume: () => actions.setMainVolume(num),
    effectsVolume: () => actions.setEffectsVolume(num),
  };
  simple[head]();
}

export function handleBridgeRequest(
  request: BridgeRequest,
  sendMidi: MidiHandler
): unknown {
  const store = useSynthStore.getState();
  switch (request.type) {
    case "getState":
      return {
        params: readParams(store),
        activeNote: store.activeKeys,
        audioReady: store.audioContext.isReady,
      };
    case "setParams": {
      const entries = Object.entries(request.params);
      const errors = entries
        .map(([name, value]) => validateParam(name, value))
        .filter(Boolean);
      if (errors.length) throw new Error(errors.join("; "));
      entries.forEach(([name, value]) => applyParam(store, name, value));
      return readParams(useSynthStore.getState());
    }
    case "listPresets":
      return presets.map(({ id, name, category, description }) => ({
        id,
        name,
        category,
        description,
      }));
    case "loadPreset": {
      const preset = getPresetById(request.presetId);
      if (!preset) throw new Error(`No preset with id "${request.presetId}"`);
      store.loadPreset(convertPresetToStoreFormat(preset));
      return { loaded: preset.name };
    }
    case "noteOn":
    case "noteOff": {
      if (!store.audioContext.isReady)
        throw new Error("Synth is off. Click the page once to start audio.");
      const velocity = request.type === "noteOn" ? 100 : 0;
      sendMidi({ data: new Uint8Array([NOTE_ON, request.midi, velocity]) });
      return null;
    }
    case "allNotesOff": {
      const key = store.activeKeys;
      const name = typeof key === "string" ? key : key?.note;
      const active = name ? noteToMidi(name) : null;
      const order = Array.from({ length: 128 }, (_, midi) => midi).filter(
        (midi) => midi !== active
      );
      if (active !== null) order.push(active);
      order.forEach((midi) =>
        sendMidi({ data: new Uint8Array([NOTE_ON, midi, 0]) })
      );
      return null;
    }
    default:
      throw new Error(
        `"${(request as { type: string }).type}" is not a control request`
      );
  }
}

export function createNoteTracker(sendMidi: MidiHandler) {
  const held = new Set<number>();
  return {
    send: (message: { data: Uint8Array }) => {
      const [, midi, velocity] = message.data;
      if (velocity > 0) held.add(midi);
      else held.delete(midi);
      sendMidi(message);
    },
    release: () => {
      [...held].reverse().forEach((midi) => {
        held.delete(midi);
        sendMidi({ data: new Uint8Array([NOTE_ON, midi, 0]) });
      });
    },
  };
}

function bridgePort(): number | null {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(window.location.search).get("ai");
  if (value === null) return null;
  return Number(value) || DEFAULT_BRIDGE_PORT;
}

export function useAiBridge(handleMidiMessage: MidiHandler) {
  const midiRef = useRef(handleMidiMessage);

  useEffect(() => {
    midiRef.current = handleMidiMessage;
  }, [handleMidiMessage]);

  useEffect(() => {
    const port = bridgePort();
    if (port === null) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const notes = createNoteTracker((message) => midiRef.current(message));

    function connect() {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      socket = ws;

      function sendJson(payload: BridgeResponse) {
        try {
          ws.send(JSON.stringify(payload));
        } catch {
          // The page has gone; the server will time out on its own.
        }
      }

      async function respond(request: BridgeRequest) {
        try {
          if (isRecordingRequest(request)) {
            const reply = await handleRecordingRequest(request);
            if ("wav" in reply) await sendWavBytes(ws, reply.wav);
            sendJson({ id: request.id, ok: true, result: reply.result });
            return;
          }
          const result = handleBridgeRequest(request, notes.send);
          sendJson({ id: request.id, ok: true, result });
        } catch (error) {
          sendJson({
            id: request.id,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      ws.onmessage = (event) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const message = parsed as {
          type?: string;
          id?: number;
          error?: string;
        };
        if (message.type === "recordingSaved") {
          if (typeof message.id === "number") confirmSaved(message.id);
          return;
        }
        if (message.type === "recordingSaveFailed") {
          if (typeof message.id === "number")
            saveFailed(message.id, message.error ?? "The recording did not save");
          return;
        }
        void respond(parsed as BridgeRequest);
      };
      ws.onclose = (event) => {
        abortAiTake("AI link closed");
        notes.release();
        if (event.code === REPLACED_CLOSE_CODE) return;
        if (!stopped) retry = setTimeout(connect, RECONNECT_MS);
      };
    }

    connect();
    return () => {
      stopped = true;
      notes.release();
      clearTimeout(retry);
      socket?.close();
    };
  }, []);
}
