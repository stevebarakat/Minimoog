import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterSingleton } from "../filterSingleton";
import { AUDIO_ASSET_PATHS, audioAssetUrl } from "../audioAssets";

vi.mock("@/utils/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/core")>()),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

class FakeAudioWorkletNode {
  port = { postMessage: vi.fn(), onmessage: null };
  connect = vi.fn();
  disconnect = vi.fn();
}

const wasmBytes = new ArrayBuffer(16);

function okResponse() {
  return {
    ok: true,
    arrayBuffer: () => Promise.resolve(wasmBytes),
  } as unknown as Response;
}

describe("filterSingleton asset loading", () => {
  const fetchMock = vi.fn<typeof fetch>();
  let audioContext: AudioContext;

  beforeEach(() => {
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("fetch", fetchMock);
    audioContext = new AudioContext();
  });

  afterEach(() => {
    filterSingleton.dispose();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("loads the worklet and WASM of the same release", async () => {
    fetchMock.mockResolvedValue(okResponse());

    const node = await filterSingleton.getFilter(audioContext);

    expect(audioContext.audioWorklet.addModule).toHaveBeenCalledWith(
      audioAssetUrl(AUDIO_ASSET_PATHS.filterProcessor)
    );
    expect(fetchMock).toHaveBeenCalledWith(
      audioAssetUrl(AUDIO_ASSET_PATHS.filterKernel),
      { integrity: __AUDIO_ASSETS__[AUDIO_ASSET_PATHS.filterKernel].integrity }
    );
    expect(
      (node as unknown as FakeAudioWorkletNode).port.postMessage
    ).toHaveBeenCalledWith(wasmBytes);
  });

  it("falls back without a filter when the WASM fails its integrity check", async () => {
    fetchMock.mockRejectedValue(new TypeError("integrity mismatch"));

    await expect(filterSingleton.getFilter(audioContext)).resolves.toBeNull();
    expect(filterSingleton.isReady()).toBe(false);
  });

  it("falls back without a filter when the WASM request fails", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
    } as Response);

    await expect(filterSingleton.getFilter(audioContext)).resolves.toBeNull();
  });

  it("tries again after a failed load instead of keeping the failure", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network error"));
    await filterSingleton.getFilter(audioContext);

    fetchMock.mockResolvedValue(okResponse());

    await expect(filterSingleton.getFilter(audioContext)).resolves.not.toBeNull();
  });
});
