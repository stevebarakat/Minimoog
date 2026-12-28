import { useCallback, useEffect, useRef } from "react";
import type { PointerEvent } from "react";
import type { WhiteKeyProps } from "../types";

/** Gesture metadata only. Note ownership stays in useKeyboardHandlers/useEnvelopes. */
export function usePianoKeyInteraction(props: WhiteKeyProps, disabled: boolean) {
  const gesture = useRef<{ id: number; note: string | null; element: HTMLButtonElement } | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const finish = useCallback(() => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = null;
    if (active.note) latest.current.onReleaseNote(active.note);
    latest.current.onPointerEnd();
    if (active.element.hasPointerCapture?.(active.id)) active.element.releasePointerCapture(active.id);
  }, []);
  useEffect(() => finish, [finish]);
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || event.button > 0 || gesture.current) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      gesture.current = { id: event.pointerId, note: props.note, element: event.currentTarget };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      props.onPointerDown();
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const active = gesture.current;
      if (!active || active.id !== event.pointerId || disabled) return;
      const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>("button[data-note]");
      const container = active.element.closest('[data-testid="keyboard-container"]');
      const note = key && !key.disabled && container?.contains(key) ? key.dataset.note ?? null : null;
      if (note === active.note) return;
      if (active.note) props.onReleaseNote(active.note);
      active.note = note;
      if (note) props.onPressNote(note);
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      if (gesture.current && gesture.current.id === event.pointerId) finish();
      else if (!gesture.current) props.onPointerUp();
    },
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => { if (gesture.current?.id === event.pointerId) finish(); },
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => { if (gesture.current?.id === event.pointerId) finish(); },
    onPointerEnter: () => { if (!disabled && !gesture.current) props.onPointerEnter(); },
    onPointerLeave: () => { if (!gesture.current) props.onPointerLeave(); },
  };
}
