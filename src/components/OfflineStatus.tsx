import { useEffect, useState } from "react";
import { registerServiceWorker } from "@/utils/serviceWorker";
import { useToast } from "./Toast";

// Registration outlives React mounts (including StrictMode's effect replay).
let started = false;
let activateUpdate: (() => void) | undefined;
let setupFailed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export default function OfflineStatus() {
  const [, render] = useState(0);
  const { showToast, removeToast } = useToast();
  const update = activateUpdate, failed = setupFailed;
  useEffect(() => {
    const listener = () => render((value) => value + 1);
    listeners.add(listener);
    if (!started) {
      started = true;
      void registerServiceWorker({
        onUpdate: (activate) => { activateUpdate = activate; notify(); },
        // Successful preparation (including after an update) stays silent.
        onOfflineReady: () => {},
      }).catch((error) => { console.warn("Offline setup failed:", error); setupFailed = true; notify(); });
    }
    return () => { listeners.delete(listener); };
  }, []);
  useEffect(() => {
    if (failed) showToast({ id: "offline-setup", title: "Offline setup", description: "Offline setup could not be completed. Keep a network connection available.", variant: "error" });
  }, [showToast, failed]);
  useEffect(() => {
    if (update) showToast({ id: "app-update", title: "Update available",
      description: "Reloading updates all open Minimoog windows.", persistent: true, retain: true,
      action: { label: "Update and reload", onClick: update } });
  }, [showToast, update]);
  useEffect(() => () => { removeToast("offline-setup"); removeToast("app-update"); }, [removeToast]);
  return null;
}
