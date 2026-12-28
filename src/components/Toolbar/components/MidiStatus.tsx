import { useEffect, useState } from "react";
import type { useMidiHandling } from "@/components/Keyboard/hooks/useMidiHandling";
import styles from "./MidiStatus.module.css";

type MidiStatusProps = Pick<ReturnType<typeof useMidiHandling>, "permissionState" | "error" | "isRetrying" | "connectedInputs" | "resetMidiState">;
export function MidiStatus({ permissionState, error, isRetrying, connectedInputs, resetMidiState }: MidiStatusProps) {
  const [showRetry, setShowRetry] = useState(Boolean(error));
  useEffect(() => { if (error) setShowRetry(true); }, [error]);
  const message = error ?? (isRetrying ? "Connecting to MIDI…" : permissionState === "unsupported" ? "MIDI is not supported in this browser." : permissionState === "granted" ? `MIDI: ${connectedInputs} input(s) connected` : "Requesting MIDI access…");
  return <aside aria-label="MIDI status" className={styles.status}>
    <span role="status" aria-atomic="true">{message}</span>
    {(showRetry || error) && <button type="button" aria-disabled={isRetrying} onClick={() => { if (!isRetrying) resetMidiState(); }}>Retry MIDI access</button>}
  </aside>;
}
