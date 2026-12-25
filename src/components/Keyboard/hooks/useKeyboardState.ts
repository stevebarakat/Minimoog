import { useCallback, useRef, useState } from "react";
import type { PressedKeysUpdate } from "./types";

export function useKeyboardState() {
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [isReleasing, setIsReleasing] = useState(false);
  // A ref, because timers and quick slides cannot wait for a render.
  const pressedKeysRef = useRef<string[]>([]);

  const setPressedKeys = useCallback((update: PressedKeysUpdate): void => {
    pressedKeysRef.current =
      typeof update === "function" ? update(pressedKeysRef.current) : update;
  }, []);

  return {
    isMouseDown,
    setIsMouseDown,
    isReleasing,
    setIsReleasing,
    pressedKeysRef,
    setPressedKeys,
  };
}
