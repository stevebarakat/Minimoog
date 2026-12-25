type Options = {
  onUpdate: (activate: () => void) => void;
  onOfflineReady: () => void;
  reload?: () => void;
};

export async function registerServiceWorker({ onUpdate, onOfflineReady, reload = () => window.location.reload() }: Options) {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  workers.addEventListener("message", (event) => {
    if (event.data?.type === "OFFLINE_READY") onOfflineReady();
  });
  let controlled = !!workers.controller;
  let reloading = false;
  workers.addEventListener("controllerchange", () => {
    // Do not reload a first-time visitor when offline preparation completes.
    if (controlled && !reloading) {
      reloading = true;
      reload();
    }
    controlled = true;
  });
  const registration = await workers.register("/sw.js", { updateViaCache: "none" });
  const offerUpdate = () => {
    if (registration.waiting && workers.controller) {
      onUpdate(() => registration.waiting?.postMessage({ type: "ACTIVATE_UPDATE" }));
    }
  };
  offerUpdate();
  const observed = new WeakSet<ServiceWorker>();
  const observeInstallation = () => {
    const installing = registration.installing;
    if (!installing || observed.has(installing)) return;
    observed.add(installing);
    const changed = () => {
      if (installing.state === "installed" && workers.controller) offerUpdate();
    };
    installing.addEventListener("statechange", changed);
    changed();
  };
  registration.addEventListener("updatefound", observeInstallation);
  observeInstallation();
  // Also handles an installation that completed before register() resolved.
  void workers.ready.then((ready) => ready.active?.postMessage({ type: "GET_OFFLINE_STATUS" }));
  const check = () => {
    if (navigator.onLine) void registration.update().catch(() => {});
  };
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  check();
}
