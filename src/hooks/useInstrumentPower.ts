import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useSynthStore } from "@/store/synthStore";
import { logger } from "@/utils";
import { isInstrumentPoweredOff, notifyInstrumentPowerOff, notifyInstrumentPowerOn } from "@/utils/audioPowerLifecycle";

export function useIsAudioRunning(context: AudioContext | null) {
  const subscribe = useCallback((changed: () => void) => {
    context?.addEventListener("statechange", changed);
    return () => context?.removeEventListener("statechange", changed);
  }, [context]);
  return useSyncExternalStore(subscribe, () => context?.state === "running");
}

/** Explicit instrument power. Each transition settles from the context's real
 * state and the latest request, never from the outcome it expected. */
export function useInstrumentPower(context: AudioContext | null) {
  const setAudioContext = useSynthStore((state) => state.setAudioContext);
  const latestRequest = useRef(0);

  const publishReadiness = useCallback(() => {
    if (!context || context.state === "closed") return;
    setAudioContext({ isReady: context.state === "running" && !isInstrumentPoweredOff(context), error: null, context });
  }, [context, setAudioContext]);

  const resume = useCallback(async () => {
    if (!context || context.state === "closed") return;
    latestRequest.current++;
    notifyInstrumentPowerOn(context);
    try { await context.resume(); } catch (error) { logger.warn("Error resuming audio context:", error); }
    publishReadiness();
  }, [context, publishReadiness]);

  const suspend = useCallback(async () => {
    if (!context || context.state === "closed") return;
    const request = ++latestRequest.current;
    notifyInstrumentPowerOff(context);
    // Also ask when the browser already suspended audio, so that it does not
    // resume by itself after an explicit power-off.
    try { await context.suspend(); } catch (error) { logger.warn("Error suspending audio context:", error); }
    if (request === latestRequest.current) {
      if (context.state === "running") notifyInstrumentPowerOn(context);
    } else if (context.state === "suspended" && !isInstrumentPoweredOff(context)) {
      await resume();
    }
    publishReadiness();
  }, [context, publishReadiness, resume]);

  useEffect(() => {
    if (!context) return;
    const enforceIntent = () => {
      if (context.state !== "running") return;
      if (isInstrumentPoweredOff(context)) void suspend();
      else publishReadiness();
    };
    context.addEventListener("statechange", enforceIntent);
    return () => context.removeEventListener("statechange", enforceIntent);
  }, [context, publishReadiness, suspend]);

  return { suspend, resume };
}
