import { AUDIO_ASSET_PATHS, audioAssetUrl, fetchAudioAsset } from "@/utils/audioAssets";

const INITIALIZATION_TIMEOUT_MS = 15000;
type FilterRequest = {
  context: AudioContext;
  controller: AbortController;
  node: AudioWorkletNode | null;
  ready: boolean;
  timeout?: ReturnType<typeof setTimeout>;
};

class FilterSingleton {
  private current: { request: FilterRequest; promise: Promise<AudioWorkletNode> } | null = null;
  private listeners = new Set<(context: AudioContext, error: Error) => void>();

  subscribe(listener: (context: AudioContext, error: Error) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  getFilter(context: AudioContext): Promise<AudioWorkletNode> {
    if (this.current?.request.context === context) return this.current.promise;
    this.dispose();
    const controller = new AbortController();
    const request: FilterRequest = { context, controller, node: null, ready: false };
    const { signal } = controller;
    let onAbort: () => void;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
    });
    const promise = Promise.race([this.initialize(request), aborted])
      .then((node) => {
        signal.throwIfAborted();
        request.ready = true;
        return node;
      })
      .catch((error: unknown) => {
        if (this.current?.request === request) this.current = null;
        controller.abort(error);
        this.cleanNode(request);
        throw error;
      })
      .finally(() => {
        clearTimeout(request.timeout);
        signal.removeEventListener("abort", onAbort);
      });
    this.current = { request, promise };
    return promise;
  }

  private async initialize(request: FilterRequest): Promise<AudioWorkletNode> {
    const { context, controller } = request;
    const { signal } = controller;
    await context.audioWorklet.addModule(audioAssetUrl(AUDIO_ASSET_PATHS.filterProcessor));
    signal.throwIfAborted();
    const bytes = await fetchAudioAsset(AUDIO_ASSET_PATHS.filterKernel, undefined, signal);
    signal.throwIfAborted();
    const node = new AudioWorkletNode(context, "huovilainen-worklet-processor-optimized", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    });
    request.node = node;
    return new Promise((resolve, reject) => {
      const failed = (error: Error) => {
        const wasReady = request.ready;
        controller.abort(error);
        reject(error);
        if (wasReady && this.current?.request === request) {
          this.current = null;
          this.cleanNode(request);
          this.listeners.forEach((listener) => listener(context, error));
        }
      };
      node.port.onmessage = ({ data }) => {
        if (data?.type === "filter-ready") resolve(node);
        else if (data?.type === "filter-error" || data?.error) {
          failed(new Error(String(data.error ?? "Filter initialization failed")));
        }
      };
      node.onprocessorerror = () => failed(new Error("Filter processor stopped working"));
      // Slow downloads must not cost the filter, so only initialization is timed.
      request.timeout = setTimeout(
        () => controller.abort(new Error("Filter initialization timed out")),
        INITIALIZATION_TIMEOUT_MS
      );
      node.port.postMessage(bytes);
    });
  }

  private cleanNode(request: FilterRequest): void {
    const node = request.node;
    if (!node) return;
    request.node = null;
    request.ready = false;
    node.onprocessorerror = null;
    node.port.onmessage = null;
    node.disconnect();
    node.port.postMessage({ type: "cleanup" });
    node.port.close();
  }

  dispose(context?: AudioContext): void {
    const request = this.current?.request;
    if (!request || (context && request.context !== context)) return;
    this.current = null;
    request.controller.abort(new DOMException("Filter setup cancelled", "AbortError"));
    this.cleanNode(request);
  }

  isReady(): boolean {
    return this.current?.request.ready ?? false;
  }
}

export const filterSingleton = new FilterSingleton();
