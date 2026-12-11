export type ParamSpec =
  | { kind: "number"; min: number; max: number }
  | { kind: "boolean" }
  | { kind: "enum"; values: readonly string[] };

export type ParamValue = number | boolean | string;

export type RecordingChannelCount = 1 | 2;
export type RecordingBitDepth = 16 | 24;

export type BridgeRecordingRequest =
  | {
      id: number;
      type: "startRecording";
      options: {
        channels: RecordingChannelCount;
        bitDepth: RecordingBitDepth;
        deferCapture?: boolean;
      };
    }
  | { id: number; type: "stopRecording" }
  | { id: number; type: "beginRecording" }
  | { id: number; type: "recorderStatus" };

export type BridgeRequest =
  | { id: number; type: "getState" }
  | { id: number; type: "setParams"; params: Record<string, ParamValue> }
  | { id: number; type: "listPresets" }
  | { id: number; type: "loadPreset"; presetId: string }
  | { id: number; type: "noteOn"; midi: number }
  | { id: number; type: "noteOff"; midi: number }
  | { id: number; type: "allNotesOff" }
  | BridgeRecordingRequest;

export type BridgeResponse =
  | { id: number; ok: true; result?: unknown }
  | { id: number; ok: false; error: string };

export type BridgeSaved = {
  type: "recordingSaved";
  id: number;
  path: string;
};

export type BridgeSaveFailed = {
  type: "recordingSaveFailed";
  id: number;
  error: string;
};

export type BridgeNotice = BridgeSaved | BridgeSaveFailed;

export type BridgeRecorderStatus = {
  attached: boolean;
  status:
    | "idle"
    | "starting"
    | "recording"
    | "saving"
    | "finished"
    | "error";
  owner: "button" | "ai" | null;
};

export type BridgeRecordingFile = {
  fileName: string;
  byteLength: number;
  durationSeconds: number;
  sampleRate: 48000;
  channels: RecordingChannelCount;
  bitsPerSample: RecordingBitDepth;
};


export const DEFAULT_BRIDGE_PORT = 7357;
export const REPLACED_CLOSE_CODE = 4000;

const knob10 = { kind: "number", min: 0, max: 10 } as const;
const toggle = { kind: "boolean" } as const;
const waveforms = [
  "triangle",
  "tri_saw",
  "sawtooth",
  "rev_saw",
  "pulse1",
  "pulse2",
  "pulse3",
] as const;
const ranges = ["lo", "32", "16", "8", "4", "2"] as const;

function oscillatorParams(n: 1 | 2 | 3): Record<string, ParamSpec> {
  const base: Record<string, ParamSpec> = {
    [`oscillator${n}.waveform`]: {
      kind: "enum",
      values: waveforms.filter((w) => w !== (n === 3 ? "tri_saw" : "rev_saw")),
    },
    [`oscillator${n}.range`]: { kind: "enum", values: ranges },
    [`oscillator${n}.volume`]: knob10,
    [`oscillator${n}.enabled`]: toggle,
  };
  if (n === 1) return base;
  return {
    ...base,
    [`oscillator${n}.frequency`]: { kind: "number", min: -8, max: 8 },
  };
}

export const PARAMS: Record<string, ParamSpec> = {
  masterTune: { kind: "number", min: -2, max: 2 },
  glideOn: toggle,
  glideTime: knob10,
  modMix: knob10,
  oscillatorModulationOn: toggle,
  osc3Control: toggle,
  osc3FilterEgSwitch: toggle,
  noiseLfoSwitch: toggle,
  lfoRate: knob10,
  lfoWaveform: { kind: "enum", values: ["triangle", "square"] },
  ...oscillatorParams(1),
  ...oscillatorParams(2),
  ...oscillatorParams(3),
  "mixer.noise.enabled": toggle,
  "mixer.noise.volume": knob10,
  "mixer.noise.noiseType": { kind: "enum", values: ["white", "pink"] },
  filterCutoff: { kind: "number", min: -5, max: 5 },
  filterEmphasis: knob10,
  filterContourAmount: knob10,
  filterAttack: knob10,
  filterDecay: knob10,
  filterSustain: knob10,
  filterModulationOn: toggle,
  keyboardControl1: toggle,
  keyboardControl2: toggle,
  loudnessAttack: knob10,
  loudnessDecay: knob10,
  loudnessSustain: knob10,
  decaySwitchOn: toggle,
  mainVolume: knob10,
  effectsVolume: knob10,
  "delay.enabled": toggle,
  "delay.mix": knob10,
  "delay.time": knob10,
  "delay.feedback": knob10,
  "reverb.enabled": toggle,
  "reverb.mix": knob10,
  "reverb.tone": knob10,
};

export function validateParam(name: string, value: unknown): string | null {
  const spec = PARAMS[name];
  if (!spec) return `Unknown parameter "${name}"`;
  if (spec.kind === "number") {
    if (typeof value !== "number" || !Number.isFinite(value))
      return `${name} must be a number`;
    if (value < spec.min || value > spec.max)
      return `${name} must be between ${spec.min} and ${spec.max}, got ${value}`;
    return null;
  }
  if (spec.kind === "boolean")
    return typeof value === "boolean" ? null : `${name} must be true or false`;
  return spec.values.includes(value as string)
    ? null
    : `${name} must be one of: ${spec.values.join(", ")}`;
}

export function readParams(state: object): Record<string, ParamValue> {
  return Object.fromEntries(
    Object.keys(PARAMS).map((name) => [
      name,
      name
        .split(".")
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown>)?.[key],
          state
        ) as ParamValue,
    ])
  );
}

const NOTE_OFFSETS: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function noteToMidi(note: string | number): number {
  if (typeof note === "number") {
    if (!Number.isInteger(note) || note < 0 || note > 127)
      throw new Error(`MIDI note must be a whole number 0-127, got ${note}`);
    return note;
  }
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(note.trim());
  if (!match) throw new Error(`Cannot read note "${note}", use e.g. C4 or F#3`);
  const [, letter, accidental, octave] = match;
  const accidentalShift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return noteToMidi(
    (Number(octave) + 1) * 12 +
      NOTE_OFFSETS[letter.toUpperCase()] +
      accidentalShift
  );
}
