export type Upload = {
  wav: Uint8Array;
  requestId: number;
};

export type UploadCollector = {
  expect: (id: number) => void;
  push: (buffer: Uint8Array) => boolean;
  close: (id: number, statedBytes: number) => void;
  fail: (reason: string) => void;
  take: () => Upload | null;
  reset: () => void;
};

/**
 * Collects the raw WAV frames that belong to one stop request. Frames carry no
 * id, so an expectation is opened before the page is asked to stop and any
 * frame that arrives outside it is ignored.
 */
export function createUploadCollector({
  maxBytes = 100 * 1024 * 1024,
}: { maxBytes?: number } = {}): UploadCollector {
  let expected: number | null = null;
  let chunks: Buffer[] = [];
  let bytes = 0;
  let done = false;
  let error: string | null = null;

  return {
    expect(id) {
      expected = id;
      chunks = [];
      bytes = 0;
      done = false;
      error = null;
    },

    push(buffer) {
      if (expected === null || done) return false;
      const chunk = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
      if (bytes + chunk.length > maxBytes) {
        error = `The recording is larger than ${Math.round(maxBytes / (1024 * 1024))} MB`;
        done = true;
        chunks = [];
        bytes = 0;
        return false;
      }
      chunks.push(chunk);
      bytes += chunk.length;
      return true;
    },

    close(id, statedBytes) {
      if (expected === null || done || id !== expected) return;
      done = true;
      if (error) return;
      if (statedBytes !== bytes) {
        error = `The page said the recording was ${statedBytes} bytes but sent ${bytes}`;
      }
    },

    fail(reason) {
      if (expected === null) return;
      error = reason;
      done = true;
    },

    take() {
      if (expected === null) return null;
      if (error) throw new Error(error);
      if (!done) throw new Error("The page did not finish sending the recording");
      return { wav: Buffer.concat(chunks), requestId: expected };
    },

    reset() {
      expected = null;
      chunks = [];
      bytes = 0;
      done = false;
      error = null;
    },
  };
}
