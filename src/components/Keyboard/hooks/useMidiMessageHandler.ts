import { useCallback } from "react";
import { MIDI } from "@/config/constants";
import type { Note } from "@/types/note";
import type { SimpleSynthObject } from "@/types/audio";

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

export function useMidiMessageHandler({
  synthObjRef,
  pressedKeysRef,
  setActiveKeysRef,
  activeKeysRef,
  pendingMod,
  pendingPitch,
}: {
  synthObjRef: {
    current: SimpleSynthObject | null;
  };
  pressedKeysRef: { current: Set<string> };
  setActiveKeysRef: { current: (note: string | null) => void };
  activeKeysRef: { current: Note | null };
  pendingMod: { current: number | null };
  pendingPitch: { current: number | null };
}) {
  return useCallback(
    (event: { data: Uint8Array }) => {
      // Don't process MIDI if synth object is not available
      if (!synthObjRef.current) {
        return;
      }

      const [status, data1, data2] = event.data;
      const messageType = status & 0xf0;
      let note: string;
      let rawValue: number;
      let newModValue: number;
      let newPitchValue: number;

      switch (messageType) {
        case MIDI.NOTE_ON:
        case MIDI.NOTE_OFF: {
          note = midiNoteToNote(data1);
          const down = messageType === MIDI.NOTE_ON && data2 > 0;
          const previous = [...pressedKeysRef.current].slice(-1)[0];
          const synth = synthObjRef.current;
          if (down) {
            if (pressedKeysRef.current.has(note)) break;
            pressedKeysRef.current.add(note);
          } else if (!pressedKeysRef.current.delete(note)) break;
          let next: string | null;
          if (synth.noteOn && synth.noteOff) {
            next = down ? synth.noteOn(note, "midi") : synth.noteOff(note, "midi");
          } else {
            next = [...pressedKeysRef.current].slice(-1)[0] ?? null;
            if (down || previous === note) {
              if (next !== null) synth.triggerAttack(next);
              else synth.triggerRelease();
            }
          }
          activeKeysRef.current = next;
          setActiveKeysRef.current(next);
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
