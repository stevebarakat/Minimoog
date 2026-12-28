import React, { useCallback, useEffect, useRef } from "react";
import styles from "./Wheel.module.css";
import { slugify } from "@/utils";
import { cn } from "@/utils";

type ModWheelProps = {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onMouseUp?: () => void;
  label?: string;
  isDisabled?: boolean;
};

function calculatePercentage(value: number, min: number, max: number): number {
  return ((value - min) / (max - min)) * 100;
}

function calculateWheelValueFromPosition(
  y: number,
  rectHeight: number,
  min: number,
  max: number,
  step: number
): number {
  const verticalPercentage = Math.max(
    0,
    Math.min(100, (1 - y / rectHeight) * 100)
  );
  const linearValue = min + ((max - min) * verticalPercentage) / 100;
  const steppedValue = Math.round(linearValue / step) * step;
  return Math.max(min, Math.min(max, steppedValue));
}

const Wheel = React.memo(function Wheel({
  value,
  min,
  max,
  step = 1,
  onChange,
  onMouseUp,
  label = "Mod",
  isDisabled = false,
}: ModWheelProps) {
  const sliderRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const keyboardActive = useRef(false);
  const release = useRef(onMouseUp);
  release.current = onMouseUp;
  const percentage = calculatePercentage(value, min, max);
  const id = slugify(label);

  const finish = useCallback(() => {
    if (pointer.current === null && !keyboardActive.current) return;
    const id = pointer.current;
    pointer.current = null;
    keyboardActive.current = false;
    if (id !== null && sliderRef.current?.hasPointerCapture?.(id)) {
      sliderRef.current.releasePointerCapture(id);
    }
    release.current?.();
  }, []);

  const changeFromPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isDisabled || !sliderRef.current) return;
    const rect = sliderRef.current.getBoundingClientRect();
    if (rect.height <= 0) return;
    onChange(calculateWheelValueFromPosition(event.clientY - rect.top, rect.height, min, max, step));
  };

  useEffect(() => { if (isDisabled) finish(); }, [isDisabled, finish]);
  useEffect(() => finish, [finish]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if (isDisabled) return;
      const isShiftPressed = e.shiftKey;
      const multiplier = isShiftPressed ? 10 : 1;
      const stepSize = step * multiplier;

      let newValue = value;

      switch (e.key) {
        case "ArrowUp":
          newValue = Math.min(max, value + stepSize);
          break;
        case "ArrowDown":
          newValue = Math.max(min, value - stepSize);
          break;
        case "Home": newValue = min; break;
        case "End": newValue = max; break;
        default:
          return;
      }

      e.preventDefault();
      keyboardActive.current = true;
      onChange(Math.max(min, Math.min(max, newValue)));
    },
    [max, min, onChange, step, value, isDisabled]
  );

  const wheelElement = (
    <div className={cn(styles.wheelContainer, isDisabled && styles.disabled)}>
      <div
        id={id}
        ref={sliderRef}
        className={styles.wheel}
        onPointerDown={event => {
          if (isDisabled || event.button > 0 || pointer.current !== null) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          changeFromPointer(event);
        }}
        onPointerMove={event => { if (pointer.current === event.pointerId) changeFromPointer(event); }}
        onPointerUp={event => { if (pointer.current === event.pointerId) finish(); }}
        onPointerCancel={event => { if (pointer.current === event.pointerId) finish(); }}
        onLostPointerCapture={event => { if (pointer.current === event.pointerId) finish(); }}
        onKeyUp={event => { if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) finish(); }}
        onBlur={finish}
        onKeyDown={handleKeyDown}
        style={{ "--thumb-position": `${percentage}%` } as React.CSSProperties}
        tabIndex={isDisabled ? -1 : 0}
        role="slider"
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-label={label}
        aria-disabled={isDisabled}
      >
        <div
          className={styles.track}
          style={{ cursor: isDisabled ? "not-allowed" : "unset" }}
        >
          <div className={styles.shadow} />
        </div>
        <div className={styles.thumb} />
      </div>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
    </div>
  );

  return wheelElement;
});

export default Wheel;
