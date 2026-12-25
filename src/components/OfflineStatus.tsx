import { useEffect, useState } from "react";
import { registerServiceWorker } from "@/utils/serviceWorker";
import styles from "./OfflineStatus.module.css";

// Registration outlives React mounts (including StrictMode's effect replay).
let started = false;
let activateUpdate: (() => void) | undefined;
let offlineReady = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export default function OfflineStatus() {
  const [, render] = useState(0);
  useEffect(() => {
    const listener = () => render((value) => value + 1);
    listeners.add(listener);
    if (!started) {
      started = true;
      void registerServiceWorker({
        onUpdate: (activate) => { activateUpdate = activate; notify(); },
        onOfflineReady: () => { offlineReady = true; notify(); },
      }).catch((error) => console.warn("Offline setup failed:", error));
    }
    return () => { listeners.delete(listener); };
  }, []);

  if (!activateUpdate && !offlineReady) return null;
  return (
    <aside className={styles.status} aria-label="App updates">
      <span role="status">{activateUpdate
        ? "An update is ready. Reloading updates all open Minimoog windows."
        : "Ready to use offline"}</span>
      {activateUpdate && <button type="button" onClick={activateUpdate}>Update and reload</button>}
    </aside>
  );
}
