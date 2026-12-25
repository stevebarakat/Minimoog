import { useCallback, useEffect, useRef } from "react";
import type { UseKeyboardHandlersProps } from "./types";
import { track } from "@vercel/analytics";
import type { NoteSource } from "@/types/audio";

export function useKeyboardHandlers({
  isMouseDown,
  setIsMouseDown,
  setPressedKeys,
  synth,
  onKeyDown,
  onKeyUp,
  onMouseDown,
  onMouseUp,
  isDisabled,
}: UseKeyboardHandlersProps) {
  const held = useRef(new Map<string, string>());
  const latest = useRef({ synth, onKeyDown, onKeyUp });
  useEffect(() => { latest.current = { synth, onKeyDown, onKeyUp }; });

  const handleKeyPress = useCallback((note: string, source: NoteSource = "pointer"): void => {
    if (isDisabled || !synth) return;
    const key = `${source}:${note}`;
    if (held.current.has(key)) return;
    held.current.set(key, note);
    setPressedKeys([...new Set(held.current.values())]);
    track("keyboard_press", { note, octave: note.replace(/[A-G]#?/, "") });
    if (synth.noteOn) synth.noteOn(note, source);
    else synth.triggerAttack(note);
    onKeyDown(note);
  }, [isDisabled, synth, setPressedKeys, onKeyDown]);

  const handleKeyRelease = useCallback((note: string, source: NoteSource = "pointer"): void => {
    if (!synth) return;
    const key = `${source}:${note}`;
    const active = [...held.current.keys()].slice(-1)[0];
    if (!held.current.delete(key)) return;
    setPressedKeys([...new Set(held.current.values())]);
    if (synth.noteOff) {
      const next = synth.noteOff(note, source);
      if (next !== null) onKeyDown(next);
      else onKeyUp(note);
    } else if (key === active) {
      const next = [...held.current.values()].slice(-1)[0];
      if (next !== undefined) { synth.triggerAttack(next); onKeyDown(next); }
      else { synth.triggerRelease(note); onKeyUp(note); }
    }
  }, [synth, setPressedKeys, onKeyDown, onKeyUp]);

  const cleanupStuckKeys = useCallback(() => {
    const current = latest.current;
    const notes = [...held.current.entries()];
    held.current.clear();
    setPressedKeys([]);
    if (current.synth.noteOff) {
      for (const [key, note] of notes) {
        const source = key.startsWith("keyboard:") ? "keyboard" : "pointer";
        const next = current.synth.noteOff(note, source);
        if (next !== null) current.onKeyDown(next);
        else current.onKeyUp(note);
      }
    } else if (notes.length) {
      current.synth.triggerRelease(notes[notes.length - 1][1]);
      for (const [, note] of notes) current.onKeyUp(note);
    }
  }, [setPressedKeys]);
  const cleanupRef = useRef(cleanupStuckKeys);
  useEffect(() => { cleanupRef.current = cleanupStuckKeys; });
  useEffect(() => () => cleanupRef.current(), []);

  const handleMouseDown = useCallback((): void => {
    if (isDisabled) return;
    setIsMouseDown(true);
    onMouseDown();
  }, [onMouseDown, isDisabled, setIsMouseDown]);

  const handleMouseUp = useCallback((): void => {
    setIsMouseDown(false);
    onMouseUp();
  }, [onMouseUp, setIsMouseDown]);

  const handleMouseLeave = useCallback((): void => {
    setIsMouseDown(false);
  }, [setIsMouseDown]);

  const handleKeyInteraction = useCallback(
    (note: string): void => {
      if (isMouseDown && !held.current.has(`pointer:${note}`)) {
        handleKeyPress(note);
      } else if (!isMouseDown && held.current.has(`pointer:${note}`)) {
        handleKeyRelease(note);
      }
    },
    [isMouseDown, handleKeyPress, handleKeyRelease]
  );

  const handleKeyLeave = useCallback(
    (note: string): void => {
      if (!isMouseDown) return;

      // Only release if this note is currently pressed
      if (held.current.has(`pointer:${note}`)) {
        handleKeyRelease(note);
      }
    },
    [isMouseDown, handleKeyRelease]
  );

  return {
    handleKeyPress,
    handleKeyRelease,
    handleMouseDown,
    handleMouseUp,
    handleMouseLeave,
    handleKeyInteraction,
    handleKeyLeave,
    cleanupStuckKeys,
  };
}
