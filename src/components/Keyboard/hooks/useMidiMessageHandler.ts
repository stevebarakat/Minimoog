import { useCallback } from "react";
import { MIDI } from "@/config/constants";
import type { Note } from "@/types/note";
import type { NoteSource, SimpleSynthObject } from "@/types/audio";

function midiNoteToNote(midiNote: number): string {
  const octave = Math.floor(midiNote / 12) - 1;
  const noteIndex = midiNote % 12;
  return `${MIDI.NOTE_NAMES[noteIndex]}${octave}`;
}

function expScale(value: number): number {
  const normalized = value / 127;
  const scaled =
    normalized < 0.3
      ? normalized * (1 / 0.3) * 0.3
      : 0.3 + Math.pow((normalized - 0.3) / 0.7, 1.5) * 0.7;
  return Math.round(scaled * 100);
}

type MidiNoteRefs = {
  synthObjRef: { current: SimpleSynthObject | null };
  // Keys physically down on each input, as `source:note` to note.
  pressedKeysRef: { current: Map<string, string> };
  setActiveKeysRef: { current: (note: string | null) => void };
  activeKeysRef: { current: Note | null };
};

function midiSource(inputId?: string): NoteSource {
  return inputId === undefined ? "midi" : `midi:${inputId}`;
}

function changeMidiNote(
  { synthObjRef, pressedKeysRef, setActiveKeysRef, activeKeysRef }: MidiNoteRefs,
  source: NoteSource,
  note: string,
  down: boolean
) {
  const synth = synthObjRef.current;
  if (!synth) return;
  const pressed = pressedKeysRef.current;
  const key = `${source}:${note}`;
  const previous = [...pressed.keys()].slice(-1)[0];
  if (down) {
    if (pressed.has(key)) return;
    pressed.set(key, note);
  } else if (!pressed.delete(key)) return;
  let next: string | null;
  if (synth.noteOn && synth.noteOff) {
    next = down ? synth.noteOn(note, source) : synth.noteOff(note, source);
    // The ownership gate publishes accepted transitions. A retired gate's
    // null result must not clear a replacement instrument's global note.
    if (down && next === null) pressed.delete(key);
    activeKeysRef.current = next;
    return;
  } else {
    next = [...pressed.values()].slice(-1)[0] ?? null;
    if (down || previous === key) {
      if (next !== null) synth.triggerAttack(next);
      else synth.triggerRelease();
    }
  }
  activeKeysRef.current = next;
  setActiveKeysRef.current(next);
}

export function useMidiInputRelease({
  synthObjRef,
  pressedKeysRef,
  setActiveKeysRef,
  activeKeysRef,
}: MidiNoteRefs) {
  return useCallback(
    (inputId: string) => {
      const source = midiSource(inputId);
      // Oldest first: only the input's newest note can be the active one, so
      // handback never passes through another note of the same input.
      for (const [key, note] of [...pressedKeysRef.current]) {
        if (key === `${source}:${note}`) {
          changeMidiNote({ synthObjRef, pressedKeysRef, setActiveKeysRef, activeKeysRef }, source, note, false);
        }
      }
    },
    [synthObjRef, pressedKeysRef, setActiveKeysRef, activeKeysRef]
  );
}

export function useMidiMessageHandler({
  synthObjRef,
  pressedKeysRef,
  setActiveKeysRef,
  activeKeysRef,
  pendingMod,
  pendingPitch,
}: MidiNoteRefs & {
  pendingMod: { current: number | null };
  pendingPitch: { current: number | null };
}) {
  return useCallback(
    (event: { data: Uint8Array }, inputId?: string) => {
      // Don't process MIDI if synth object is not available
      if (!synthObjRef.current) {
        return;
      }

      const [status, data1, data2] = event.data;
      const messageType = status & 0xf0;
      let rawValue: number;
      let newModValue: number;
      let newPitchValue: number;

      switch (messageType) {
        case MIDI.NOTE_ON:
        case MIDI.NOTE_OFF: {
          changeMidiNote(
            { synthObjRef, pressedKeysRef, setActiveKeysRef, activeKeysRef },
            midiSource(inputId),
            midiNoteToNote(data1),
            messageType === MIDI.NOTE_ON && data2 > 0
          );
          break;
        }
        case MIDI.CONTROL_CHANGE: {
          switch (data1) {
            case MIDI.CC_MODULATION:
              newModValue = expScale(data2);
              pendingMod.current = newModValue;
              break;
            default:
          }
          break;
        }
        case MIDI.PITCH_BEND: {
          rawValue = (data2 << 7) + data1;
          // MIDI pitch bend: 0 = full down, 8192 = center, 16383 = full up
          // Convert to 0-100 range where 50 = center (no bend)
          newPitchValue = Math.round(((rawValue - 8192) / 8191) * 50 + 50);
          pendingPitch.current = newPitchValue;
          break;
        }
        default:
      }
    },
    [
      synthObjRef,
      pressedKeysRef,
      setActiveKeysRef,
      activeKeysRef,
      pendingMod,
      pendingPitch,
    ]
  );
}
