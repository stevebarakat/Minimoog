import { useEffect, useRef, useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { decodeURLSettings } from "@/utils/urlUtils";
import { validatePersistedSettings, sameSettings } from "@/utils/settingsContract";

const MARKER = "__minimoogSharedLink";
// Document identity only, never an application flag or patch store. Do not rely on
// timeOrigin alone: privacy modes may round clocks across successive documents.
const DOCUMENT_ID = globalThis.crypto?.randomUUID?.() ?? `${performance.timeOrigin}:${Math.random()}`;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

// Read the existing persistence boundary without writing another record.
function savedPatch() {
  try {
    const raw = localStorage.getItem("minimoog:synth-settings");
    if (raw === null) return null;
    const result = validatePersistedSettings(JSON.parse(raw));
    return result.repaired ? null : result.settings;
  } catch { return null; }
}

export function useURLSync() {
  const [status, setStatus] = useState<"none" | "ok" | "unsupported">("none");
  const [historyWarning, setHistoryWarning] = useState(false);
  const [persistenceWarning, setPersistenceWarning] = useState(false);
  const [usingSavedEdits, setUsingSavedEdits] = useState(false);
  // Also prevents StrictMode's repeated effect setup if history writes are denied.
  // It contains no settings, and cannot promise protection across a new document/remount.
  const appliedInMount = useRef<string | null>(null);
  useEffect(() => {
    const result = decodeURLSettings(window.location.search, useSynthStore.getState());
    const hasPatch = result.status === "ok" && !!Object.keys(result.state ?? {}).length;
    setStatus(result.status === "ok" && !hasPatch ? "none" : result.status);
    if (!hasPatch || !result.state) return;

    const identity = window.location.pathname + window.location.search;
    let entry: Record<string, unknown> | null = null;
    try {
      const state: unknown = window.history.state;
      if (state === null || record(state)) entry = state ?? {};
      else setHistoryWarning(true); // Never replace a different consumer's state container.
    } catch { setHistoryWarning(true); }
    const marker = entry?.[MARKER];
    const alreadyApplied = record(marker) && marker.version === 1 && marker.url === identity;
    const stored = savedPatch();
    const sameDocument = record(marker) && marker.documentId === DOCUMENT_ID;
    // A consumed entry without recoverable persistence must restore the link in a new document.
    // Keep live edits on React remounts of this document even when storage is unavailable.
    if ((!alreadyApplied || (!stored && !sameDocument)) && appliedInMount.current !== identity) {
      useSynthStore.getState().loadPreset(result.state);
      // A throwing application must remain retryable: mark only after it returns successfully.
      appliedInMount.current = identity;
    }
    if (entry && (alreadyApplied || appliedInMount.current === identity)) {
      try {
        window.history.replaceState({ ...entry, [MARKER]: { version: 1, url: identity, documentId: DOCUMENT_ID } }, "");
      } catch { setHistoryWarning(true); }
    }
    const current = useSynthStore.getState();
    const persisted = savedPatch();
    setUsingSavedEdits(alreadyApplied && !!persisted && sameSettings(persisted, current) && !sameSettings({ ...current, ...result.state }, current));
    setPersistenceWarning(!persisted || !sameSettings(persisted, current));
  }, []);
  return {
    status, historyWarning, persistenceWarning, usingSavedEdits,
    // A new clean entry makes Back return to the original, still-marked shared entry.
    openWithoutLink: () => window.location.assign(window.location.pathname + window.location.hash),
  };
}
