import { useEffect, useRef } from "react";
import type { useMidiHandling } from "@/components/Keyboard/hooks/useMidiHandling";
import { useToast } from "@/components/Toast";

type MidiStatusProps = Pick<ReturnType<typeof useMidiHandling>, "permissionState" | "error" | "isRetrying" | "connectedInputs" | "resetMidiState">;
export function MidiStatus({ permissionState, error, isRetrying, connectedInputs, resetMidiState }: MidiStatusProps) {
  const { showToast, removeToast } = useToast();
  const retry = useRef(false);
  const previousInputs = useRef<number | null>(null);
  useEffect(() => {
    if (error) retry.current = true;
    if (permissionState === "unsupported" && !error && !isRetrying) {
      retry.current = false;
      removeToast("midi-access");
      showToast({ id: "midi-unsupported", title: "MIDI", description: "MIDI is not supported in this browser." });
    } else if (retry.current) {
      // resetMidiState clears the error before its new effect sets isRetrying.
      // An unknown/prompt render is still pending, never a successful retry.
      const pending = isRetrying || (!error && permissionState !== "granted" && permissionState !== "unsupported" && permissionState !== "denied");
      showToast({ id: "midi-access", title: "MIDI access",
        description: error ? "MIDI access needs attention." : pending ? "Connecting to MIDI…" : "MIDI access is ready.",
        details: error ? [error] : undefined, variant: error ? "error" : pending ? "info" : "success",
        persistent: Boolean(error) || pending, retain: Boolean(error) || pending,
        action: { label: "Retry MIDI access", pending, onClick: () => { if (!pending) { retry.current = true; resetMidiState(); } } } });
      if (!error && !isRetrying && permissionState === "granted") retry.current = false;
    }
    if (permissionState === "granted" && !error) {
      if (previousInputs.current !== null && previousInputs.current !== connectedInputs) showToast({
        id: "midi-connectivity", title: "MIDI", description: connectedInputs ? `MIDI: ${connectedInputs} input(s) connected` : "MIDI input disconnected.",
      });
      previousInputs.current = connectedInputs;
    }
  }, [permissionState, error, isRetrying, connectedInputs, resetMidiState, showToast, removeToast]);
  useEffect(() => () => { removeToast("midi-access"); removeToast("midi-connectivity"); removeToast("midi-unsupported"); }, [removeToast]);
  return null;
}
