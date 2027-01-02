import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_ASSET_PATHS,
  audioAssetUrl,
  fetchAudioAsset,
  type AudioAssetManifest,
} from "../audioAssets";

const WASM = AUDIO_ASSET_PATHS.filterKernel;
const WORKLET = AUDIO_ASSET_PATHS.filterProcessor;

const release1: AudioAssetManifest = {
  [WASM]: { version: "1111111111111111", integrity: "sha256-old-wasm" },
  [WORKLET]: { version: "2222222222222222", integrity: "sha256-worklet" },
};

const release2: AudioAssetManifest = {
  ...release1,
  [WASM]: { version: "3333333333333333", integrity: "sha256-new-wasm" },
};

function stubFetch(response: Partial<Response> | Error) {
  const fetchMock = vi.fn(() =>
    response instanceof Error
      ? Promise.reject(response)
      : Promise.resolve(response as Response)
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sourceFiles = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/__tests__/**", "!/src/test/**"],
  { query: "?raw", import: "default", eager: true }
);

// Legal/source anchors are user navigation or downloads, not runtime audio loads.
function rawAudioLoads(source: string) {
  const loadingSource = source.replace(/<a\b[^>]*>/g, (anchor) =>
    anchor.replace(/\bhref=(?:"[^"]*"|'[^']*'|\{`[^`]*`\})/g, "")
  );
  return [...loadingSource.matchAll(/["'`](\/audio\/[^"'`]+)/g)].map(([, url]) => url);
}

describe("audio asset URLs", () => {
  it("versions every audio asset the app loads from the build's content hashes", () => {
    Object.values(AUDIO_ASSET_PATHS).forEach((path) => {
      const asset = __AUDIO_ASSETS__[path];
      expect(asset, path).toBeDefined();
      expect(asset.version).toMatch(/^[0-9a-f]{16}$/);
      expect(asset.integrity).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/);
      expect(audioAssetUrl(path)).toBe(`${path}?v=${asset.version}`);
    });
  });

  it("gives a modified asset a new URL", () => {
    expect(audioAssetUrl(WASM, release2)).not.toBe(
      audioAssetUrl(WASM, release1)
    );
  });

  it("keeps an unchanged asset's URL, so it stays cached across releases", () => {
    expect(audioAssetUrl(WORKLET, release2)).toBe(
      audioAssetUrl(WORKLET, release1)
    );
  });

  it("refuses an asset that the build did not hash", () => {
    expect(() => audioAssetUrl(WASM, {})).toThrow(/Unknown audio asset/);
  });

  it("loads audio assets only through the versioned helpers", () => {
    expect(Object.keys(sourceFiles)).toContain("/src/utils/filterSingleton.ts");
    const rawAudioUrls = Object.entries(sourceFiles)
      .filter(([file]) => file !== "/src/utils/audioAssets.ts")
      .flatMap(([file, source]) =>
        rawAudioLoads(source).map((url) => `${file}: ${url}`)
      );

    expect(rawAudioUrls).toEqual([]);
  });

  it("exempts legal/download anchors while still rejecting raw worklet and WASM loads", () => {
    const source = [
      '<a href="/audio/moog-filters/COPYING.LESSER">License</a>',
      '<a href={`/audio/moog-filters/${path}`} download>Source</a>',
      'audioWorklet.addModule("/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js")',
      'fetch("/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm")',
      'const href="/audio/noise-generators/white-noise-processor.js"; audioWorklet.addModule(href)',
    ].join("\n");
    expect(rawAudioLoads(source)).toEqual([
      "/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js",
      "/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm",
      "/audio/noise-generators/white-noise-processor.js",
    ]);
  });
});

describe("fetchAudioAsset", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests the versioned URL with the expected integrity", async () => {
    const bytes = new ArrayBuffer(8);
    const fetchMock = stubFetch({
      ok: true,
      arrayBuffer: () => Promise.resolve(bytes),
    });

    await expect(fetchAudioAsset(WASM, release2)).resolves.toBe(bytes);
    expect(fetchMock).toHaveBeenCalledWith(`${WASM}?v=3333333333333333`, {
      integrity: "sha256-new-wasm",
    });
  });

  it("rejects when the server does not return the asset", async () => {
    stubFetch({ ok: false, status: 404, statusText: "Not Found" });

    await expect(fetchAudioAsset(WASM, release1)).rejects.toThrow(
      `Failed to load ${WASM}: 404 Not Found`
    );
  });

  it("rejects when the bytes do not match the expected integrity", async () => {
    stubFetch(new TypeError("Failed to fetch: integrity mismatch"));

    await expect(fetchAudioAsset(WASM, release1)).rejects.toThrow(
      /integrity/
    );
  });
});
