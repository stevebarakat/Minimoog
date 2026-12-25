import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterSingleton } from "../filterSingleton";
import { AUDIO_ASSET_PATHS, audioAssetUrl } from "../audioAssets";

class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];
  port = {
    postMessage: vi.fn(), close: vi.fn(),
    onmessage: null as ((event: MessageEvent) => void) | null,
  };
  onprocessorerror: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  constructor() { FakeAudioWorkletNode.instances.push(this); }
  message(data: object) { this.port.onmessage?.(new MessageEvent("message", { data })); }
}

const wasmBytes = new ArrayBuffer(16);
const fetchMock = vi.fn<typeof fetch>();
function okResponse() { return new Response(wasmBytes); }
async function createdNode() {
  await vi.waitFor(() => expect(FakeAudioWorkletNode.instances.length).toBeGreaterThan(0));
  return FakeAudioWorkletNode.instances[FakeAudioWorkletNode.instances.length - 1];
}

beforeEach(() => {
  vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
  vi.stubGlobal("fetch", fetchMock);
  FakeAudioWorkletNode.instances = [];
  fetchMock.mockResolvedValue(okResponse());
});
afterEach(() => {
  filterSingleton.dispose();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("filter initialization", () => {
  it("loads versioned assets but stays pending until the worklet acknowledges initialization", async () => {
    const context = new AudioContext();
    let resolved = false;
    const pending = filterSingleton.getFilter(context).then((node) => { resolved = true; return node; });
    const node = await createdNode();
    expect(resolved).toBe(false);
    expect(filterSingleton.isReady()).toBe(false);
    expect(context.audioWorklet.addModule).toHaveBeenCalledWith(audioAssetUrl(AUDIO_ASSET_PATHS.filterProcessor));
    expect(fetchMock).toHaveBeenCalledWith(audioAssetUrl(AUDIO_ASSET_PATHS.filterKernel), expect.objectContaining({
      integrity: __AUDIO_ASSETS__[AUDIO_ASSET_PATHS.filterKernel].integrity,
      signal: expect.any(AbortSignal),
    }));
    expect(node.port.postMessage).toHaveBeenCalledWith(wasmBytes);
    node.message({ type: "filter-ready" });
    await expect(pending).resolves.toBe(node);
    expect(filterSingleton.isReady()).toBe(true);
  });

  it("deduplicates concurrent loads and reuses the initialized node", async () => {
    const context = new AudioContext();
    const first = filterSingleton.getFilter(context);
    const second = filterSingleton.getFilter(context);
    expect(second).toBe(first);
    const node = await createdNode();
    node.message({ type: "filter-ready" });
    await expect(first).resolves.toBe(node);
    await expect(filterSingleton.getFilter(context)).resolves.toBe(node);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
  });

  it.each([new TypeError("integrity mismatch"), new TypeError("network failure")])("rejects failed asset loads: %s", async (error) => {
    fetchMock.mockRejectedValue(error);
    await expect(filterSingleton.getFilter(new AudioContext())).rejects.toThrow(error.message);
    expect(filterSingleton.isReady()).toBe(false);
    expect(FakeAudioWorkletNode.instances).toHaveLength(0);
  });

  it("rejects failed worklet module loads", async () => {
    const context = new AudioContext();
    vi.mocked(context.audioWorklet.addModule).mockRejectedValueOnce(new Error("module failed"));
    await expect(filterSingleton.getFilter(context)).rejects.toThrow("module failed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects unsuccessful WASM responses", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await expect(filterSingleton.getFilter(new AudioContext())).rejects.toThrow("503");
  });

  it("rejects reported initialization errors without throwing from the message handler", async () => {
    const pending = filterSingleton.getFilter(new AudioContext());
    const rejected = expect(pending).rejects.toThrow("bad WASM");
    const node = await createdNode();
    expect(() => node.message({ type: "filter-error", error: "bad WASM" })).not.toThrow();
    await rejected;
    expect(node.disconnect).toHaveBeenCalled();
    expect(node.port.close).toHaveBeenCalled();
  });

  it("rejects processorerror during initialization", async () => {
    const pending = filterSingleton.getFilter(new AudioContext());
    const rejected = expect(pending).rejects.toThrow("processor stopped");
    const node = await createdNode();
    node.onprocessorerror?.();
    await rejected;
    expect(filterSingleton.isReady()).toBe(false);
  });

  it("surfaces runtime processor failure and invalidates the cached node", async () => {
    const context = new AudioContext();
    const failed = vi.fn();
    const unsubscribe = filterSingleton.subscribe(failed);
    try {
      const pending = filterSingleton.getFilter(context);
      const node = await createdNode();
      node.message({ type: "filter-ready" });
      await pending;
      node.onprocessorerror?.();
      expect(failed).toHaveBeenCalledWith(context, expect.any(Error));
      expect(filterSingleton.isReady()).toBe(false);
      expect(node.port.close).toHaveBeenCalled();
    } finally { unsubscribe(); }
  });

  it("tries again after a failed load", async () => {
    const context = new AudioContext();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(filterSingleton.getFilter(context)).rejects.toThrow("offline");
    const retry = filterSingleton.getFilter(context);
    const node = await createdNode();
    node.message({ type: "filter-ready" });
    await expect(retry).resolves.toBe(node);
  });

  it("keeps waiting for slow downloads and still connects the filter", async () => {
    vi.useFakeTimers();
    const context = new AudioContext();
    vi.mocked(context.audioWorklet.addModule).mockReturnValue(
      new Promise((resolve) => setTimeout(resolve, 16000))
    );
    fetchMock.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(okResponse()), 16000))
    );
    const outcome = filterSingleton.getFilter(context).catch((error: Error) => error);
    await vi.advanceTimersByTimeAsync(32000);
    const [node] = FakeAudioWorkletNode.instances;
    node?.message({ type: "filter-ready" });
    expect(await outcome).toBe(node);
    expect(filterSingleton.isReady()).toBe(true);
  });

  it("times out when a downloaded filter never acknowledges initialization", async () => {
    vi.useFakeTimers();
    const pending = filterSingleton.getFilter(new AudioContext());
    const rejected = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(15000);
    await rejected;
    expect(FakeAudioWorkletNode.instances[0].port.close).toHaveBeenCalled();
    expect(filterSingleton.isReady()).toBe(false);
  });

  it("cancels a pending acknowledgement and disconnects the node on disposal", async () => {
    const pending = filterSingleton.getFilter(new AudioContext());
    const rejected = expect(pending).rejects.toThrow("cancelled");
    const node = await createdNode();
    filterSingleton.dispose();
    await rejected;
    expect(node.disconnect).toHaveBeenCalled();
    expect(node.port.close).toHaveBeenCalled();
    expect(node.port.onmessage).toBeNull();
    expect(filterSingleton.isReady()).toBe(false);
  });

  it("cancels stale context setup before it can create or publish a node", async () => {
    const old = new AudioContext();
    let finish!: () => void;
    vi.mocked(old.audioWorklet.addModule).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const stale = filterSingleton.getFilter(old);
    const rejected = expect(stale).rejects.toThrow("cancelled");
    const current = filterSingleton.getFilter(new AudioContext());
    await rejected;
    finish();
    const node = await createdNode();
    node.message({ type: "filter-ready" });
    await expect(current).resolves.toBe(node);
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
  });
});
