export type AudioAssetManifest = Readonly<
  Record<string, { version: string; integrity: string }>
>;

export const AUDIO_ASSET_PATHS = {
  filterProcessor:
    "/audio/moog-filters/huovilainen/huovilainen-worklet-processor-optimized.js",
  filterKernel: "/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm",
  overloadMeter: "/audio/audio-processors/overload-meter-processor.js",
  modulationMonitor: "/audio/audio-processors/modulation-monitor-processor.js",
  delay: "/audio/audio-processors/delay-processor.js",
  whiteNoise: "/audio/noise-generators/white-noise-processor.js",
  pinkNoise: "/audio/noise-generators/pink-noise-processor.js",
  impulseResponse: "/audio/impulse-responses/impulse-response.wav",
} as const;

export type AudioAssetPath =
  (typeof AUDIO_ASSET_PATHS)[keyof typeof AUDIO_ASSET_PATHS];

export function audioAssetUrl(
  path: AudioAssetPath,
  manifest: AudioAssetManifest = __AUDIO_ASSETS__
): string {
  const asset = manifest[path];
  if (!asset) throw new Error(`Unknown audio asset: ${path}`);
  return `${path}?v=${asset.version}`;
}

export async function fetchAudioAsset(
  path: AudioAssetPath,
  manifest: AudioAssetManifest = __AUDIO_ASSETS__,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const asset = manifest[path];
  if (!asset) throw new Error(`Unknown audio asset: ${path}`);
  const response = await fetch(audioAssetUrl(path, manifest), {
    integrity: asset.integrity,
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to load ${path}: ${response.status} ${response.statusText}`
    );
  }
  return response.arrayBuffer();
}
