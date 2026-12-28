import { useRef, useEffect, useLayoutEffect, useState, useCallback } from "react";
import { logger } from "@/utils/core";

type MIDIMessageEvent = { data: Uint8Array };
type MIDIPort = {
  type: "input" | "output";
  state: "connected" | "disconnected";
  id: string;
  name: string;
};
type MIDIInput = MIDIPort & {
  type: "input";
  onmidimessage: ((event: MIDIMessageEvent) => void) | null;
};
type MIDIAccess = {
  inputs: Map<string, MIDIInput>;
  onstatechange: ((event: { port: MIDIPort }) => void) | null;
};

declare global {
  interface Navigator {
    requestMIDIAccess(options?: { sysex?: boolean }): Promise<MIDIAccess>;
    midi?: {
      requestAccess(): Promise<MIDIAccess>;
      addEventListener(type: string, listener: EventListener): void;
      removeEventListener(type: string, listener: EventListener): void;
    };
  }
}

export function useMidiDeviceSetup(
  handleMidiMessage: (event: MIDIMessageEvent, inputId: string) => void,
  releaseMidiInput: (inputId: string) => void,
  isMobile: boolean
) {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [connectedInputs, setConnectedInputs] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const session = useRef<{ restart: () => void } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<
    "granted" | "denied" | "prompt" | "unknown" | "unsupported"
  >("unknown");
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (isMobile) { setConnectedInputs(0); return; }
    let active = true;
    let access: MIDIAccess | null = null;
    type Registration = { input: MIDIInput; live: boolean; handler: (event: MIDIMessageEvent) => void };
    const inputs = new Map<string, Registration>();
    const publishInputs = () => { if (active) setConnectedInputs(inputs.size); };
    const retire = (registration: Registration, release: boolean) => {
      if (!registration.live) return;
      registration.live = false;
      const input = registration.input;
      const ownsHandler = input.onmidimessage === registration.handler;
      if (ownsHandler) input.onmidimessage = null;
      if (inputs.get(input.id) === registration) inputs.delete(input.id);
      publishInputs();
      if (release && active && ownsHandler) releaseMidiInput(input.id);
    };
    const bind = (input: MIDIInput) => {
      if (!active || input.state !== "connected") return;
      const previous = inputs.get(input.id);
      if (previous?.input === input) return;
      if (previous) retire(previous, true);
      // Releasing can synchronously cause another registration. Do not
      // overwrite a newer binding established by that callback.
      if (!active || inputs.has(input.id)) return;
      const registration: Registration = { input, live: true, handler: message => {
        if (active && registration.live && inputs.get(input.id) === registration &&
            input.onmidimessage === registration.handler && input.state === "connected") {
          handleMidiMessage(message, input.id);
        }
      } };
      inputs.set(input.id, registration);
      input.onmidimessage = registration.handler;
      publishInputs();
    };
    const stateChanged = ({ port }: { port: MIDIPort }) => {
      if (!active || access?.onstatechange !== stateChanged || port.type !== "input") return;
      if (port.state === "connected") bind(port as MIDIInput);
      else {
        const registration = inputs.get(port.id);
        // An old object's delayed disconnect must not release a replacement.
        if (registration?.input === port) retire(registration, true);
      }
    };
    const current = { restart: () => {
      if (!active) return;
      for (const registration of [...inputs.values()]) retire(registration, true);
      if (active) setAttempt(value => value + 1);
    } };
    session.current = current;
    setIsRetrying(true);
    setPermissionState("prompt");
    setError(null);
    void (async () => {
      try {
        if (navigator.midi) access = await navigator.midi.requestAccess();
        else if (navigator.requestMIDIAccess) access = await navigator.requestMIDIAccess({ sysex: false });
        else {
          if (active) { setPermissionState("unsupported"); setError(null); }
          return;
        }
        // A permission request cannot be cancelled, but its result can retire
        // without attaching handlers or publishing component state.
        if (!active) return;
        access.onstatechange = stateChanged;
        access.inputs.forEach(bind);
        setPermissionState("granted"); setRetryCount(0); setError(null);
      } catch (error) {
        if (!active) return;
        logger.error("MIDI access error:", error);
        if (error instanceof Error && error.name === "NotAllowedError") {
          setPermissionState("denied");
          setError("MIDI access was denied. You can reset this in Page Info (click the tune icon next to the URL) or refresh the page to try again.");
        } else setError("Failed to connect to MIDI devices. Please check your MIDI settings and try again.");
      }
    })().finally(() => { if (active) setIsRetrying(false); });
    return () => {
      // A disabled/reconfigured live adapter releases its input owners. On
      // component unmount, the instrument generation retires them instead;
      // MIDI teardown must not publish over another instrument's active note.
      const ownedIds = [...inputs.values()].filter(reg => reg.input.onmidimessage === reg.handler).map(reg => reg.input.id);
      active = false;
      if (access?.onstatechange === stateChanged) access.onstatechange = null;
      for (const registration of [...inputs.values()]) retire(registration, false);
      if (session.current === current) session.current = null;
      if (mounted.current) for (const id of ownedIds) releaseMidiInput(id);
    };
  }, [handleMidiMessage, releaseMidiInput, isMobile, attempt]);

  const retryMidiAccess = useCallback(() => {
    if (!session.current) return;
    if (permissionState === "denied") {
      // If permissions are denied, we can't retry without a page refresh
      // Show user how to reset permissions
      setError(
        "MIDI permissions are blocked. To fix this:\n\n" +
          "1. Click the tune icon (🔒) next to the URL\n" +
          "2. Select 'Page Info' or 'Site Settings'\n" +
          "3. Find 'MIDI' in permissions\n" +
          "4. Reset to 'Ask' or 'Allow'\n" +
          "5. Refresh this page\n\n" +
          "Or simply refresh the page to try again."
      );
      return;
    }

    // For other errors, try to reconnect
    setIsRetrying(true);
    setRetryCount((prev) => prev + 1);

    // Clear any existing error
    setError(null);

    // Attempt to reconnect
    session.current?.restart();
  }, [permissionState]);

  const resetMidiState = useCallback(() => {
    if (!session.current) return;
    // Reset all MIDI state and try again
    setError(null);
    setPermissionState("unknown");
    setRetryCount(0);
    session.current?.restart();
  }, []);

  // Listen for page visibility changes to auto-retry when user returns from settings
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden && permissionState === "denied") {
        // Page became visible again, user might have changed permissions
        logger.info(
          "Page became visible, checking if MIDI permissions were reset"
        );
        resetMidiState();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [permissionState, resetMidiState]);


  return {
    error,
    permissionState,
    isRetrying,
    retryMidiAccess,
    resetMidiState,
    retryCount, connectedInputs,
  };
}
