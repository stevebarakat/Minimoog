import styles from "./RockerSwitch.module.css";
import { slugify, cn } from "@/utils";
import { useRockerSwitchKeyboard } from "./hooks";
import { useEffect, useRef, useCallback } from "react";

type SwitchLabel = string | React.ReactElement;

type RockerSwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  topLabelLeft?: SwitchLabel;
  topLabel?: SwitchLabel;
  topLabelRight?: SwitchLabel;
  leftLabel?: SwitchLabel;
  bottomLabelLeft?: SwitchLabel;
  bottomLabel?: SwitchLabel;
  bottomLabelRight?: SwitchLabel;
  theme?: "black" | "orange" | "blue" | "white";
  style?: React.CSSProperties;
  orientation?: "horizontal" | "vertical";
  disabled?: boolean;
  testid?: string;
  autoFocus?: boolean;
};

type LabelRowProps = {
  className: string;
  left?: SwitchLabel;
  center?: SwitchLabel;
  right?: SwitchLabel;
  centerClassName: string;
  centerStyle?: React.CSSProperties;
};

function LabelRow({
  className,
  left,
  center,
  right,
  centerClassName,
  centerStyle,
}: LabelRowProps) {
  if (left === undefined && center === undefined && right === undefined) {
    return null;
  }

  return (
    <div className={className}>
      {left && <span className={styles.left}>{left}</span>}
      {center && (
        <span className={centerClassName} style={centerStyle}>
          {center}
        </span>
      )}
      {right && <span className={styles.right}>{right}</span>}
    </div>
  );
}

function RockerSwitch({
  checked,
  onCheckedChange,
  label = "",
  theme = "black",
  topLabelLeft,
  topLabel,
  topLabelRight,
  leftLabel,
  bottomLabelLeft,
  bottomLabel,
  bottomLabelRight,
  style,
  orientation = "horizontal",
  disabled = false,
  testid,
  autoFocus = false,
}: RockerSwitchProps) {
  const id = slugify(label);

  const { switchRef } = useRockerSwitchKeyboard({
    checked,
    onCheckedChange,
    disabled,
  });

  const wasFocusedRef = useRef(false);

  useEffect(() => {
    if (wasFocusedRef.current && switchRef.current) {
      requestAnimationFrame(() => {
        if (switchRef.current && document.activeElement !== switchRef.current) {
          switchRef.current.focus();
        }
      });
    }
  });

  const handleSwitchRef = useCallback(
    (element: HTMLLabelElement | null) => {
      switchRef.current = element;
      if (autoFocus && element && !disabled) {
        element.focus();
        wasFocusedRef.current = true;
      }
    },
    [autoFocus, disabled, switchRef]
  );

  function handlePointerDown(e: React.PointerEvent) {
    e.preventDefault();
    if (switchRef.current) {
      switchRef.current.focus();
      wasFocusedRef.current = true;
    }
  }

  function handleClick() {
    requestAnimationFrame(() => {
      if (switchRef.current && document.activeElement !== switchRef.current) {
        switchRef.current.focus();
        wasFocusedRef.current = true;
      }
    });
  }

  function handleBlur() {
    wasFocusedRef.current = false;
  }

  return (
    <div className={cn(styles[orientation], styles[theme])} style={style}>
      <LabelRow
        className={styles.topLabel}
        left={topLabelLeft}
        center={topLabel}
        right={topLabelRight}
        centerClassName={styles.center}
        centerStyle={{
          backdropFilter: orientation === "vertical" ? "none" : "blur(10px)",
        }}
      />

      {leftLabel && <span className={styles.leftLabel}>{leftLabel}</span>}

      <label
        htmlFor={id}
        ref={handleSwitchRef}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onBlur={handleBlur}
      >
        <input
          id={id}
          data-testid={testid || ""}
          disabled={disabled}
          className={styles.state}
          type="checkbox"
          onChange={(e) => !disabled && onCheckedChange(e.target.checked)}
          checked={checked}
        />
        <div
          className={cn(styles.switch, disabled && "disabled")}
          role="button"
          aria-pressed={checked}
          aria-label={label}
        >
          <span className="sr-only">{label}</span>
        </div>
      </label>

      <LabelRow
        className={styles.bottomLabel}
        left={bottomLabelLeft}
        center={bottomLabel}
        right={bottomLabelRight}
        centerClassName={cn(styles.center, styles[`${orientation}Label`])}
      />
    </div>
  );
}

export default RockerSwitch;
