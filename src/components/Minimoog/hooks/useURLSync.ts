import { useEffect, useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { decodeURLSettings } from "@/utils/urlUtils";

export function useURLSync() {
  const [status, setStatus] = useState<"none" | "ok" | "unsupported">("none");
  useEffect(() => {
    const result = decodeURLSettings(window.location.search, useSynthStore.getState());
    const hasPatch = result.status === "ok" && !!Object.keys(result.state ?? {}).length;
    setStatus(result.status === "ok" && !hasPatch ? "none" : result.status);
    if (hasPatch && result.state) {
      useSynthStore.getState().loadPreset(result.state);
    }
  }, []);
  return {
    status,
    // Navigation removes only the query. Never clear the saved synth or preferences.
    openWithoutLink: () => window.location.assign(window.location.pathname + window.location.hash),
  };
}
