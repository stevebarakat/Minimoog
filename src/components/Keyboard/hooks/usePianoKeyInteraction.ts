import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { PointerEvent, RefObject } from "react";

type PointerControls = {
  disabled: boolean;
  onPress: (note: string) => void;
  onRelease: (note: string) => void;
  onStart: () => void;
  onEnd: () => void;
};

/** Keyboard-level contact metadata, not an audio gate or a second note ledger.
 * Only first arrival/final departure reaches the existing pointer-note owner. */
export function usePianoKeyInteraction(container: RefObject<HTMLDivElement | null>, controls: PointerControls) {
  const pointers = useRef(new Map<number, { note: string | null; capture: HTMLButtonElement }>());
  const latest = useRef(controls);
  latest.current = controls;

  const releaseIfLast = useCallback((note: string | null) => {
    if (note && ![...pointers.current.values()].some(pointer => pointer.note === note)) latest.current.onRelease(note);
  }, []);
  const finish = useCallback((id: number) => {
    const pointer = pointers.current.get(id);
    if (!pointer) return;
    pointers.current.delete(id);
    releaseIfLast(pointer.note);
    if (!pointers.current.size) latest.current.onEnd();
    if (pointer.capture.hasPointerCapture?.(id)) pointer.capture.releasePointerCapture(id);
  }, [releaseIfLast]);
  useEffect(() => () => {
    for (const id of [...pointers.current.keys()]) finish(id);
  }, [finish]);

  // A supported tablet layout can remove individual keys without unmounting
  // the keyboard. Retire captures whose original element was removed.
  useLayoutEffect(() => {
    for (const [id, pointer] of pointers.current) if (!container.current?.contains(pointer.capture)) finish(id);
  });

  const changeNote = (pointer: { note: string | null }, note: string | null) => {
    if (pointer.note === note) return;
    const previous = pointer.note;
    pointer.note = null;
    releaseIfLast(previous);
    const alreadyHeld = [...pointers.current.values()].some(other => other.note === note);
    pointer.note = note;
    if (note && !alreadyHeld) latest.current.onPress(note);
  };
  const keyAt = (element: Element | null) => {
    const key = element?.closest<HTMLButtonElement>("button[data-note]");
    return key && !key.disabled && container.current?.contains(key) ? key : null;
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (latest.current.disabled || event.button > 0 || pointers.current.has(event.pointerId)) return;
      const key = keyAt(event.target instanceof Element ? event.target : null);
      const note = key?.dataset.note;
      if (!key || !note) return;
      // Let native pointer focus update :focus-visible modality. Programmatic
      // focus after preventDefault can retain a keyboard-only focus outline.
      // Capture stays on the original native button to retain its disabled-click
      // behavior. Contact ownership is keyboard-wide and keyed only by ID.
      const pointer = { note: null as string | null, capture: key };
      pointers.current.set(event.pointerId, pointer);
      key.setPointerCapture?.(event.pointerId);
      latest.current.onStart();
      changeNote(pointer, note);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const pointer = pointers.current.get(event.pointerId);
      if (!pointer || latest.current.disabled) return;
      changeNote(pointer, keyAt(document.elementFromPoint(event.clientX, event.clientY))?.dataset.note ?? null);
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => finish(event.pointerId),
    onPointerCancel: (event: PointerEvent<HTMLDivElement>) => finish(event.pointerId),
    onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => finish(event.pointerId),
  };
}
