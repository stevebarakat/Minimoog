import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "../serviceWorker";

function setup(controlled = true) {
  vi.stubEnv("PROD", true);
  const installing = Object.assign(new EventTarget(), { state: "installing" });
  const waiting = { postMessage: vi.fn() };
  const registration = Object.assign(new EventTarget(), {
    waiting: controlled ? waiting : null,
    installing,
    update: vi.fn().mockResolvedValue(undefined),
  });
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    register: vi.fn().mockResolvedValue(registration),
    ready: Promise.resolve(registration),
  });
  vi.stubGlobal("navigator", { serviceWorker: container, onLine: true });
  return { installing, waiting, registration, container };
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("offline registration", () => {
  it("does not register during development", async () => {
    const { container } = setup();
    vi.stubEnv("PROD", false);
    await registerServiceWorker({ onUpdate: vi.fn(), onOfflineReady: vi.fn() });
    expect(container.register).not.toHaveBeenCalled();
  });

  it("offers a waiting update but activates only when accepted", async () => {
    const { container, waiting } = setup();
    const onUpdate = vi.fn();
    await registerServiceWorker({ onUpdate, onOfflineReady: vi.fn() });
    expect(container.register).toHaveBeenCalledWith("/sw.js", { updateViaCache: "none" });
    expect(waiting.postMessage).not.toHaveBeenCalled();
    onUpdate.mock.calls[0][0]();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_UPDATE" });
  });

  it("reports first-install offline readiness without offering an update", async () => {
    const { container } = setup(false);
    const onUpdate = vi.fn();
    const onOfflineReady = vi.fn();
    await registerServiceWorker({ onUpdate, onOfflineReady });
    container.dispatchEvent(new Event("controllerchange"));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onOfflineReady).not.toHaveBeenCalled();
    container.dispatchEvent(new MessageEvent("message", { data: { type: "OFFLINE_READY" } }));
    expect(onOfflineReady).toHaveBeenCalled();
  });

  it("reloads existing windows once when the accepted worker takes control", async () => {
    const { container } = setup();
    const reload = vi.fn();
    await registerServiceWorker({ onUpdate: vi.fn(), onOfflineReady: vi.fn(), reload });
    container.dispatchEvent(new Event("controllerchange"));
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("detects an update that finishes downloading after registration", async () => {
    const { registration, installing } = setup();
    registration.waiting = null;
    const onUpdate = vi.fn();
    await registerServiceWorker({ onUpdate, onOfflineReady: vi.fn() });
    registration.dispatchEvent(new Event("updatefound"));
    registration.waiting = { postMessage: vi.fn() };
    installing.state = "installed";
    installing.dispatchEvent(new Event("statechange"));
    expect(onUpdate).toHaveBeenCalledOnce();
  });
});
