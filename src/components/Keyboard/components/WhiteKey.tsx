import React from "react";
import styles from "../Keyboard.module.css";
import { cn } from "@/utils";
import type { WhiteKeyProps } from "../types";
import { usePianoKeyInteraction } from "../hooks/usePianoKeyInteraction";
import { useIsSynthDisabled } from "@/store/selectors";

export function WhiteKey(props: WhiteKeyProps) {
  const { isActive, note } = props;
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
      data-testid={`key-${note}`}
      className={cn(
        styles.whiteKey,
        isActive && styles.whiteKeyActive,
        isDisabled && styles.disabled
      )}
      aria-pressed={isActive}
      aria-label={`Piano key ${note.replace("#", " sharp ")}`}
    />
  );
}

export default React.memo(WhiteKey);
