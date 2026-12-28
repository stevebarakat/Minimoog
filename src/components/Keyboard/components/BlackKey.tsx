import React from "react";
import styles from "../Keyboard.module.css";
import { cn } from "@/utils";
import type { BlackKeyProps } from "../types";
import { usePianoKeyInteraction } from "../hooks/usePianoKeyInteraction";
import { useIsSynthDisabled } from "@/store/selectors";

export function BlackKey(props: BlackKeyProps) {
  const { isActive, note, position, width } = props;
  const isDisabled = useIsSynthDisabled();
  const interactions = usePianoKeyInteraction(props, isDisabled);

  return (
    <button
      type="button"
      disabled={isDisabled}
      data-note={note}
      {...interactions}
      onKeyDown={event => props.onKeyboardPress(note, event)}
      onBlur={() => props.onKeyboardBlur(note)}
      className={cn(
        styles.blackKey,
        isActive && styles.blackKeyActive,
        isDisabled && styles.disabled
      )}
      style={{
        left: `${position}%`,
        width: `${width}%`,
      }}
      aria-pressed={isActive}
      aria-label={`Piano key ${note.replace("#", " sharp ")}`}
    />
  );
}

export default React.memo(BlackKey);
