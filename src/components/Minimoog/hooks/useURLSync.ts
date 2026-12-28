import { useEffect, useRef, useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { decodeURLSettings } from "@/utils/urlUtils";
import { validatePersistedSettings } from "@/utils/settingsContract";

const MARKER = "__minimoogSharedLink";
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

// This is only an observation of the existing persistence boundary, never another save/store.
function currentPatchIsSaved(): boolean {
  try {
    const raw = localStorage.getItem("minimoog:synth-settings");
    if (raw === null) return false;
    return JSON.stringify(validatePersistedSettings(JSON.parse(raw)).settings) ===
      JSON.stringify(validatePersistedSettings(useSynthStore.getState()).settings);
  } catch { return false; }
}

export function useURLSync() {
  const [status, setStatus] = useState<"none" | "ok" | "unsupported">("none");
  const [historyWarning, setHistoryWarning] = useState(false);
  const [persistenceWarning, setPersistenceWarning] = useState(false);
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
    if (!alreadyApplied && appliedInMount.current !== identity) {
      useSynthStore.getState().loadPreset(result.state);
      // A throwing application must remain retryable: mark only after it returns successfully.
      appliedInMount.current = identity;
      if (entry) {
        try {
          window.history.replaceState({ ...entry, [MARKER]: { version: 1, url: identity } }, "");
        } catch { setHistoryWarning(true); }
      }
    }
    setPersistenceWarning(!currentPatchIsSaved());
  }, []);
  return {
    status, historyWarning, persistenceWarning,
    // A new clean entry makes Back return to the original, still-marked shared entry.
    openWithoutLink: () => window.location.assign(window.location.pathname + window.location.hash),
  };
}
