import { useCallback, useEffect, useRef } from "react";
import type { UseKeyboardHandlersProps } from "./types";
import { track } from "@vercel/analytics";
import { useSynthStore } from "@/store/synthStore";

const ATTACK_DELAY_MS = 5;
const RETRIGGER_DELAY_MS = 10;
const MIN_GATE_MS = 15;

type PendingAttack = { note: string; released: boolean; attack: () => void };

export function useKeyboardHandlers({
  isMouseDown,
  setIsMouseDown,
  pressedKeys,
  setPressedKeys,
  synth,
  activeKeys,
  onKeyDown,
  onKeyUp,
  onMouseDown,
  onMouseUp,
  isDisabled,
}: UseKeyboardHandlersProps) {
  const glideOn = useSynthStore((state) => state.glideOn);

  const latestRef = useRef({ synth, onKeyDown, onKeyUp, pressedKeys, glideOn });
  const pendingAttackRef = useRef<PendingAttack | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endNoteRef = useRef<(note: string) => void>(() => {});

  useEffect(() => {
    latestRef.current = { synth, onKeyDown, onKeyUp, pressedKeys, glideOn };
  }, [synth, onKeyDown, onKeyUp, pressedKeys, glideOn]);

  const clearScheduled = useCallback((): void => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingAttackRef.current = null;
  }, []);

  useEffect(() => clearScheduled, [clearScheduled]);

  const scheduleAttack = useCallback(
    (note: string, delay: number): void => {
      clearScheduled();
      const pending: PendingAttack = { note, released: false, attack };
      pendingAttackRef.current = pending;

      function releaseNote(): void {
        clearScheduled();
        endNoteRef.current(note);
      }

      function attack(): void {
        clearScheduled();
        const latest = latestRef.current;
        // Losing focus or pressing Escape clears the pressed keys.
        if (!pending.released && !latest.pressedKeys.includes(note)) return;
        latest.synth?.triggerAttack(note);
        latest.onKeyDown(note);
        // A key released before its attack still sounds briefly, then ends.
        if (pending.released) timerRef.current = setTimeout(releaseNote, MIN_GATE_MS);
      }

      timerRef.current = setTimeout(attack, delay);
    },
    [clearScheduled]
  );

  const endNote = useCallback(
    (note: string): void => {
      clearScheduled();
      const latest = latestRef.current;
      const [nextKey] = latest.pressedKeys
        .filter((key) => key !== note)
        .slice(-1);

      if (nextKey === undefined) {
        latest.synth?.triggerRelease(note);
        latest.onKeyUp(note);
      } else if (latest.glideOn) {
        latest.synth?.triggerAttack(nextKey);
        latest.onKeyDown(nextKey);
      } else {
        latest.synth?.triggerRelease(note);
        scheduleAttack(nextKey, RETRIGGER_DELAY_MS);
      }
    },
    [clearScheduled, scheduleAttack]
  );

  useEffect(() => {
    endNoteRef.current = endNote;
  }, [endNote]);

  const handleKeyPress = useCallback(
    (note: string): void => {
      if (isDisabled || !synth) return;

      // Prevent duplicate key triggering - if note is already pressed, don't trigger again
      if (pressedKeys.includes(note)) return;

      setPressedKeys((previousKeys) => {
        const updatedKeys = previousKeys.includes(note)
          ? previousKeys
          : [...previousKeys, note];
        return updatedKeys;
      });

      // Track keyboard usage
      track("keyboard_press", {
        note: note,
        octave: note.replace(/[A-G]#?/, ""),
      });

      // A quick slide or roll must not swallow the note still waiting to start.
      pendingAttackRef.current?.attack();
      scheduleAttack(note, ATTACK_DELAY_MS);
    },
    [isDisabled, synth, setPressedKeys, pressedKeys, scheduleAttack]
  );

  const handleKeyRelease = useCallback(
    (note: string): void => {
      // Releases still count while the power is off, or the note stays on.
      if (!synth) return;

      setPressedKeys((previousKeys) => {
        const remainingKeys = previousKeys.filter((key) => key !== note);
        return remainingKeys;
      });

      const pending = pendingAttackRef.current;
      if (pending?.note === note) {
        pending.released = true;
      } else if (note === activeKeys) {
        endNote(note);
      }
    },
    [synth, activeKeys, setPressedKeys, endNote]
  );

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
      if (isMouseDown && !pressedKeys.includes(note)) {
        handleKeyPress(note);
      } else if (!isMouseDown && pressedKeys.includes(note)) {
        handleKeyRelease(note);
      }
    },
    [isMouseDown, pressedKeys, handleKeyPress, handleKeyRelease]
  );

  const handleKeyLeave = useCallback(
    (note: string): void => {
      if (!isMouseDown) return;

      // Only release if this note is currently pressed
      if (pressedKeys.includes(note)) {
        handleKeyRelease(note);
      }
    },
    [isMouseDown, pressedKeys, handleKeyRelease]
  );

  // Cleanup function to release all pressed keys and reset state
  const cleanupStuckKeys = useCallback((): void => {
    if (isDisabled || !synth) return;

    // Release all currently pressed keys
    pressedKeys.forEach((note) => {
      synth.triggerRelease(note);
      onKeyUp(note);
    });

    // Reset pressed keys state
    setPressedKeys([]);
  }, [isDisabled, synth, pressedKeys, onKeyUp, setPressedKeys]);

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
