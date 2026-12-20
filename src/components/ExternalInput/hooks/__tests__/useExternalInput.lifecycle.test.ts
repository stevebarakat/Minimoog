import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExternalInput } from "../useExternalInput";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { FakeMediaStream } from "@/test/fakeMediaStream";
import { createExternalInputVolumeRange } from "@/store/types/synth";
import { getPooledWorkletNode } from "@/utils";

vi.mock("@/store/synthStore", () => ({
  useSynthStore: vi.fn(),
}));

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getPooledWorkletNode: vi.fn(() => ({
    port: { onmessage: null },
    connect: vi.fn(),
    disconnect: vi.fn(),
  })),
}));

type Deferred = {
  resolve: (stream: MediaStream) => void;
  reject: (error: unknown) => void;
};

const getUserMedia = vi.fn<(c?: MediaStreamConstraints) => Promise<MediaStream>>();

function setExternalInput(enabled: boolean, volume = 5) {
  const { mixer } = createMockStore();
  const state = createMockStore({
    mixer: {
      ...mixer,
      external: { enabled, volume: createExternalInputVolumeRange(volume) },
    },
  });
  vi.mocked(useSynthStore).mockReturnValue(state);
}

function deferNextRequest() {
  const deferred: Partial<Deferred> = {};
  getUserMedia.mockImplementationOnce(
    () =>
      new Promise<MediaStream>((resolve, reject) => {
        deferred.resolve = resolve;
        deferred.reject = reject;
      })
  );
  return deferred;
}

async function flush() {
  await act(async () => {});
}

function renderInput(audioContext: AudioContext | null) {
  const onError = vi.fn();
  const mixerNode = new AudioContext().createGain();
  const view = renderHook(
    ({ context }) => useExternalInput(context, mixerNode, onError),
    { initialProps: { context: audioContext } }
  );
  return { ...view, onError, mixerNode };
}

async function renderAndSwitchOn(audioContext: AudioContext, volume = 5) {
  setExternalInput(false, volume);
  const view = renderInput(audioContext);
  await flush();
  setExternalInput(true, volume);
  view.rerender({ context: audioContext });
  await flush();
  return view;
}

function liveTracks(streams: FakeMediaStream[]) {
  return streams
    .flatMap((stream) => stream.tracks)
    .filter((track) => track.readyState === "live");
}

describe("useExternalInput microphone lifecycle", () => {
  let audioContext: AudioContext;
  let stream: FakeMediaStream;

  beforeEach(() => {
    vi.clearAllMocks();
    audioContext = new AudioContext();
    stream = new FakeMediaStream();
    getUserMedia.mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("captures the microphone once and feeds it into the input gain", async () => {
    await renderAndSwitchOn(audioContext);

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    const source = vi.mocked(audioContext.createMediaStreamSource).mock
      .results[0].value;
    expect(source.connect).toHaveBeenCalledTimes(1);
    expect(liveTracks([stream])).toHaveLength(1);
  });

  it("stops every track when External Input is switched off", async () => {
    const { rerender } = await renderAndSwitchOn(audioContext);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    setExternalInput(false);
    rerender({ context: audioContext });

    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    const source = vi.mocked(audioContext.createMediaStreamSource).mock
      .results[0].value;
    expect(source.disconnect).toHaveBeenCalled();
  });

  it("stops every track when the component unmounts", async () => {
    const { unmount } = await renderAndSwitchOn(audioContext);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    unmount();

    expect(liveTracks([stream])).toHaveLength(0);
  });

  it("stops every track when the synth is powered off", async () => {
    const { rerender } = await renderAndSwitchOn(audioContext);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    rerender({ context: null });

    expect(liveTracks([stream])).toHaveLength(0);
  });

  it("stops a stream that arrives after External Input was switched off", async () => {
    const pending = deferNextRequest();
    const { rerender } = await renderAndSwitchOn(audioContext);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    setExternalInput(false);
    rerender({ context: audioContext });
    pending.resolve?.(stream);
    await flush();

    expect(liveTracks([stream])).toHaveLength(0);
    expect(audioContext.createMediaStreamSource).not.toHaveBeenCalled();
  });

  it("stops a stream that arrives after unmount", async () => {
    const pending = deferNextRequest();
    const { unmount } = await renderAndSwitchOn(audioContext);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    unmount();
    pending.resolve?.(stream);
    await flush();

    expect(liveTracks([stream])).toHaveLength(0);
    expect(audioContext.createMediaStreamSource).not.toHaveBeenCalled();
  });

  it("asks for the microphone once when toggled quickly while a request is pending", async () => {
    const pending = deferNextRequest();
    const { rerender } = await renderAndSwitchOn(audioContext);

    setExternalInput(false);
    rerender({ context: audioContext });
    setExternalInput(true);
    rerender({ context: audioContext });
    await flush();
    pending.resolve?.(stream);
    await flush();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(liveTracks([stream])).toEqual(stream.tracks);
    expect(audioContext.createMediaStreamSource).toHaveBeenCalledTimes(1);
  });

  it("reports a denial once when toggled quickly while a request is pending", async () => {
    const pending = deferNextRequest();
    const { rerender, onError } = await renderAndSwitchOn(audioContext);

    setExternalInput(false);
    rerender({ context: audioContext });
    setExternalInput(true);
    rerender({ context: audioContext });
    await flush();
    pending.reject?.(new DOMException("Denied", "NotAllowedError"));
    await flush();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("asks again after a pending request has been answered", async () => {
    const { rerender } = await renderAndSwitchOn(audioContext);
    setExternalInput(false);
    rerender({ context: audioContext });
    const second = new FakeMediaStream();
    getUserMedia.mockResolvedValueOnce(second);

    setExternalInput(true);
    rerender({ context: audioContext });
    await flush();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(liveTracks([stream, second])).toEqual(second.tracks);
  });

  it("changes volume without re-requesting the microphone or rebuilding the graph", async () => {
    const { rerender } = await renderAndSwitchOn(audioContext, 5);

    setExternalInput(true, 8);
    rerender({ context: audioContext });
    await flush();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(audioContext.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(stream.tracks[0].stop).not.toHaveBeenCalled();
    const input = vi.mocked(audioContext.createGain).mock.results[0].value;
    expect(input.gain.setValueAtTime).toHaveBeenLastCalledWith(0.8, 0);
  });

  it("reports denied permission and captures nothing", async () => {
    getUserMedia.mockRejectedValueOnce(
      new DOMException("Denied", "NotAllowedError")
    );
    const { onError } = await renderAndSwitchOn(audioContext);

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Microphone access denied" })
    );
    expect(audioContext.createMediaStreamSource).not.toHaveBeenCalled();
  });

  it("reports browsers without microphone capture", async () => {
    Reflect.deleteProperty(navigator, "mediaDevices");
    const { onError } = await renderAndSwitchOn(audioContext);

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ title: "External Input not supported" })
    );
  });

  it("stops the stream and reports an error when the source can't be created", async () => {
    vi.mocked(audioContext.createMediaStreamSource).mockImplementationOnce(
      () => {
        throw new Error("context closed");
      }
    );
    const { onError } = await renderAndSwitchOn(audioContext);

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(liveTracks([stream])).toHaveLength(0);
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ title: "External Input failed to start" })
    );
  });

  it("does not report a failure that arrives after teardown", async () => {
    const pending = deferNextRequest();
    const { unmount, onError } = await renderAndSwitchOn(audioContext);

    unmount();
    pending.reject?.(new DOMException("Denied", "NotAllowedError"));
    await flush();

    expect(onError).not.toHaveBeenCalled();
  });

  it("captures the microphone when External Input is already on at load", async () => {
    setExternalInput(true);
    renderInput(audioContext);

    expect(getUserMedia).not.toHaveBeenCalled();
    await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("still works without the overload meter", async () => {
    vi.mocked(getPooledWorkletNode).mockImplementationOnce(() => {
      throw new ReferenceError("AudioWorkletNode is not defined");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { mixerNode } = await renderAndSwitchOn(audioContext);

    const input = vi.mocked(audioContext.createGain).mock.results[0].value;
    expect(input.connect).toHaveBeenCalledWith(mixerNode);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
