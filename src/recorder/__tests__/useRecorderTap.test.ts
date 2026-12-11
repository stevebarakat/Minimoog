import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRecorder } from "../recorder";
import { useRecorderTap } from "../useRecorderTap";

function makeContext() {
  return {
    state: "running",
    sampleRate: 48000,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    audioWorklet: { addModule: vi.fn().mockResolvedValue(undefined) },
    createGain: vi.fn(),
  } as unknown as AudioContext;
}

function makeMaster() {
  return { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode;
}

describe("useRecorderTap", () => {
  afterEach(() => {
    getRecorder().detach();
    vi.restoreAllMocks();
  });

  it("mounts by storing references and builds nothing", () => {
    const attachSpy = vi.spyOn(getRecorder(), "attach");
    const ctx = makeContext();
    const master = makeMaster();
    const { unmount } = renderHook(() =>
      useRecorderTap(ctx, master as unknown as GainNode)
    );

    expect(attachSpy).toHaveBeenCalledWith(ctx, master);
    expect(getRecorder().isAttached).toBe(true);
    expect(ctx.audioWorklet.addModule).not.toHaveBeenCalled();
    expect(ctx.createGain).not.toHaveBeenCalled();

    unmount();
  });

  it("does not build anything without a context", () => {
    const attachSpy = vi.spyOn(getRecorder(), "attach");
    renderHook(() => useRecorderTap(null, null));
    expect(attachSpy).not.toHaveBeenCalled();
    expect(getRecorder().isAttached).toBe(false);
  });

  it("is idempotent for a second render with the same references", () => {
    const attachSpy = vi.spyOn(getRecorder(), "attach");
    const detachSpy = vi.spyOn(getRecorder(), "detach");
    const ctx = makeContext();
    const master = makeMaster();
    const { rerender, unmount } = renderHook(() =>
      useRecorderTap(ctx, master as unknown as GainNode)
    );
    rerender();
    expect(attachSpy).toHaveBeenCalledTimes(1);
    expect(detachSpy).not.toHaveBeenCalled();
    unmount();
    expect(detachSpy).toHaveBeenCalledTimes(1);
  });
});
