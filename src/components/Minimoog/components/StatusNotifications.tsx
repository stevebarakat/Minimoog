import { useEffect } from "react";
import { useToast } from "@/components/Toast";
import type { useURLSync } from "../hooks/useURLSync";

export function StatusNotifications({ link, engineError }: { link: ReturnType<typeof useURLSync>; engineError?: string | null }) {
  const { showToast, removeToast } = useToast();
  useEffect(() => {
    if (link.status === "none") { removeToast("shared-link"); return; }
    const unsupported = link.status === "unsupported";
    const warnings = [
      link.historyWarning && "Reload protection is unavailable. Reloading may restore the original patch. Copy your edits with Save Settings before leaving.",
      link.persistenceWarning && "Your current patch could not be verified in browser storage. Edits may be lost after leaving. Copy your edits with Save Settings.",
    ].filter((value): value is string => Boolean(value));
    const message = unsupported ? "This link version is not supported. No settings from this link were applied."
      : link.usingSavedEdits ? "Loaded saved settings that differ from the original patch in this link. Later edits are saved when browser storage is available; Save Settings shares the current patch."
      : "This link represents the original patch. Later edits are saved separately in this browser when storage is available.";
    showToast({ id: "shared-link", title: "Shared settings link", description: unsupported ? message : warnings.length ? "Edits may not survive reload. See Details before leaving." : "The link represents the original patch; later edits are saved separately.",
      details: [message, ...warnings], persistent: unsupported || warnings.length > 0, retain: true,
      action: { label: "Open without this link", onClick: link.openWithoutLink } });
  }, [link, showToast, removeToast]);
  useEffect(() => {
    if (engineError) showToast({ id: "engine", title: "Audio engine", description: engineError, variant: "error" });
    else removeToast("engine");
  }, [engineError, showToast, removeToast]);
  useEffect(() => () => { removeToast("shared-link"); removeToast("engine"); }, [removeToast]);
  return null;
}
