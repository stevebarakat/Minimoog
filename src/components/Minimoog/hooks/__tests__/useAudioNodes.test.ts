import { StrictMode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAudioNodes } from "../useAudioNodes";
import { useFilterModulation } from "../useFilterModulation";
import { useFilterParameters } from "../useFilterParameters";
import { useFilterEnvelope } from "../useFilterEnvelope";
import { useEffectsNodes } from "../useEffectsNodes";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { createFilterCutoffRange, createFilterEmphasisRange, createVolumeRange, createFilterEnvelopeRange, createFilterContourRange, createModWheelRange } from "@/store/types/synth";
import { calculateKeyboardControlledCutoff, mapResonance } from "@/utils/core";
import { filterSingleton } from "@/utils/filterSingleton";

// Use the real reactive store so readiness is not supplied by forced test rerenders.
vi.unmock("@/store/synthStore");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

class TestWorklet {
  static instances: TestWorklet[] = [];
  static acknowledge = true;
  parameters: Map<string, AudioParam>;
  onprocessorerror: (() => void) | null = null;
  port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((data: unknown) => {
      if (data instanceof ArrayBuffer && TestWorklet.acknowledge) {
        queueMicrotask(() => this.message({ type: "filter-ready" }));
      }
    }),
    close: vi.fn(),
  };
  connect = vi.fn();
  disconnect = vi.fn();
  constructor(readonly context: AudioContext, readonly processor: string) {
    this.parameters = new Map(["delayTime", "feedback", "wetLevel", "dryLevel", "enabled"].map((name) => [name, context.createGain().gain]));
    TestWorklet.instances.push(this);
  }
  message(data: object) { this.port.onmessage?.(new MessageEvent("message", { data })); }
}

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  TestWorklet.instances = [];
  TestWorklet.acknowledge = true;
  vi.stubGlobal("AudioWorkletNode", TestWorklet);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response(new ArrayBuffer(16)));
  useSynthStore.setState(createMockStore({
    filterCutoff: createFilterCutoffRange(2), filterEmphasis: createFilterEmphasisRange(6),
    filterModulationOn: false, effectsVolume: createVolumeRange(3),
    delay: { enabled: true, time: createFilterEnvelopeRange(3), feedback: createVolumeRange(2), mix: createVolumeRange(4) },
    reverb: { enabled: true, mix: createVolumeRange(3), tone: createFilterEnvelopeRange(8) },
  }));
});
afterEach(() => { cleanup(); filterSingleton.dispose(); vi.unstubAllGlobals(); fetchMock.mockReset(); vi.useRealTimers(); });

function testContext() {
  const context = new AudioContext();
  context.decodeAudioData = vi.fn(async () => new OfflineAudioContext(1, 128, 44100).startRendering());
  return context;
}

function filterWorklet() {
  return TestWorklet.instances.find((node) => node.processor.includes("huovilainen"));
}

describe("audio graph readiness", () => {
  it("keeps fully wet reverb on dry fallback until its impulse response is ready", async () => {
    const impulse = deferred<Response>();
    const ctx = testContext();
    const state = useSynthStore.getState();
    useSynthStore.setState({ reverb: { ...state.reverb, mix: createVolumeRange(10) }, delay: { ...state.delay, enabled: false } });
    fetchMock.mockImplementation(async (input) => String(input).includes(".wav") ? impulse.promise : new Response(new ArrayBuffer(16)));
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.dryGain).not.toBeNull());
    expect(result.current.reverbNode).toBeNull();
    expect(result.current.dryGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, ctx.currentTime, 0.01);
    expect(result.current.reverbMixGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, ctx.currentTime, 0.01);
    await act(async () => impulse.resolve(new Response(new ArrayBuffer(16))));
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    expect(result.current.dryGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, ctx.currentTime, 0.01);
    expect(result.current.reverbMixGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, ctx.currentTime, 0.01);
    expect(useSynthStore.getState().reverb.mix).toBe(10);
  });

  it.each(["download", "decode"])("keeps fully wet patches audible on reverb %s failure", async (failure) => {
    const ctx = testContext();
    const state = useSynthStore.getState();
    useSynthStore.setState({ reverb: { ...state.reverb, mix: createVolumeRange(10) }, delay: { ...state.delay, enabled: false } });
    if (failure === "download") fetchMock.mockImplementation(async (input) => {
      if (String(input).includes(".wav")) throw new Error("missing impulse");
      return new Response(new ArrayBuffer(16));
    });
    else vi.mocked(ctx.decodeAudioData).mockRejectedValueOnce(new Error("bad impulse"));
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.engineError).toContain("Reverb could not load"));
    expect(result.current.reverbNode).toBeNull();
    expect(result.current.dryGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, ctx.currentTime, 0.01);
    expect(result.current.reverbMixGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, ctx.currentTime, 0.01);
    expect(useSynthStore.getState().reverb.mix).toBe(10);
  });

  it.each([false, true])("does not replay a released note after filter readiness (modulation=%s)", async (modulation) => {
    TestWorklet.acknowledge = false;
    useSynthStore.setState({ filterModulationOn: modulation });
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(filterWorklet()).toBeDefined());
    const node = filterWorklet()!;
    act(() => result.current.filterEnvelope?.triggerAttack());
    act(() => result.current.filterEnvelope?.triggerRelease());
    act(() => node.message({ type: "filter-ready" }));
    await waitFor(() => expect(result.current.filterNode).toBe(node));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    expect(node.port.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ envelopeAttack: expect.any(Object) }));
  });

  it.each([false, true])("replays a still-held note once after filter readiness (modulation=%s)", async (modulation) => {
    TestWorklet.acknowledge = false;
    useSynthStore.setState({ filterModulationOn: modulation });
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(filterWorklet()).toBeDefined());
    const node = filterWorklet()!;
    act(() => result.current.filterEnvelope?.triggerAttack());
    act(() => node.message({ type: "filter-ready" }));
    await waitFor(() => expect(node.port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ envelopeAttack: expect.any(Object) })));
    const attacks = node.port.postMessage.mock.calls.filter(([data]) => typeof data === "object" && data !== null && "envelopeAttack" in data);
    expect(attacks).toHaveLength(1);
  });

  it("master bypass mutes only wet output, restores dry sound and preserves effect settings", async () => {
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    const { delay, reverb } = useSynthStore.getState();
    act(() => useSynthStore.setState({ effectsEnabled: false }));
    expect(result.current.effectsGain?.gain.setValueAtTime).toHaveBeenLastCalledWith(0, ctx.currentTime);
    expect(result.current.dryGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, ctx.currentTime, 0.01);
    act(() => useSynthStore.setState({ effectsVolume: createVolumeRange(5) }));
    expect(result.current.effectsGain?.gain.setValueAtTime).toHaveBeenLastCalledWith(0, ctx.currentTime);
    act(() => useSynthStore.setState({ effectsEnabled: true }));
    expect(result.current.effectsGain?.gain.setValueAtTime).toHaveBeenLastCalledWith(0.25, ctx.currentTime);
    expect(result.current.dryGain?.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.7, ctx.currentTime, 0.01);
    expect(useSynthStore.getState().delay).toEqual(delay);
    expect(useSynthStore.getState().reverb).toEqual(reverb);
  });

  it("connects the dry/output path while all asset downloads are still pending", async () => {
    const ctx = testContext();
    vi.mocked(ctx.audioWorklet.addModule).mockReturnValue(new Promise(() => {}));
    fetchMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.dryGain).not.toBeNull());
    expect(result.current.loudnessEnvelopeGain?.connect).toHaveBeenCalledWith(result.current.dryGain);
    expect(result.current.dryGain?.connect).toHaveBeenCalledWith(result.current.masterGain);
    expect(result.current.effectsGain?.connect).toHaveBeenCalledWith(result.current.masterGain);
    expect(result.current.mixerNode?.connect).toHaveBeenCalledWith(result.current.loudnessEnvelopeGain);
    expect(result.current.effectsGain?.gain.setValueAtTime).toHaveBeenLastCalledWith(0.09, ctx.currentTime);
    expect(result.current.filterNode).toBeNull();
  });

  it("publishes initialized filters and applies current cutoff/resonance without a UI interaction", async () => {
    TestWorklet.acknowledge = false;
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(filterWorklet()).toBeDefined());
    const node = filterWorklet()!;
    expect(result.current.filterNode).toBeNull();
    expect(node.port.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "parameter-update" }));
    // A preset edit during initialization must be the one applied after the ack.
    act(() => useSynthStore.setState({ filterCutoff: createFilterCutoffRange(4) }));
    act(() => node.message({ type: "filter-ready" }));
    await waitFor(() => expect(result.current.filterNode).toBe(node));
    expect(node.port.postMessage).toHaveBeenCalledWith({ filterControls: expect.objectContaining({ cutoff: 4 }) });
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "parameter-update", parameter: "resonance", value: mapResonance(6) });
    expect(result.current.mixerNode?.connect).toHaveBeenLastCalledWith(node);
    expect(node.connect).toHaveBeenCalledWith(result.current.loudnessEnvelopeGain);
  });

  it("connects delay and applies saved settings while the impulse response is slow, then connects reverb", async () => {
    const impulse = deferred<Response>();
    fetchMock.mockImplementation(async (input) => String(input).includes(".wav") ? impulse.promise : new Response(new ArrayBuffer(16)));
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.delayNode).not.toBeNull());
    const delay = TestWorklet.instances.find((node) => node.processor === "delay-processor")!;
    expect(result.current.reverbNode).toBeNull();
    expect(result.current.delayMixGain?.connect).toHaveBeenCalledWith(delay);
    expect(delay.connect).toHaveBeenCalledWith(result.current.effectsGain);
    expect(delay.parameters.get("delayTime")?.setValueAtTime).toHaveBeenLastCalledWith(0.6, ctx.currentTime);
    await act(async () => { impulse.resolve(new Response(new ArrayBuffer(16))); });
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    expect(result.current.reverbMixGain?.connect).toHaveBeenCalledWith(result.current.reverbNode);
    expect(result.current.delayNode).toBe(delay);
    const tone = vi.mocked(ctx.createBiquadFilter).mock.results[0].value;
    expect(tone.frequency.setValueAtTime).toHaveBeenLastCalledWith(1640, ctx.currentTime);
  });

  it("keeps reverb available while delay module loading is slow", async () => {
    const ctx = testContext();
    vi.mocked(ctx.audioWorklet.addModule).mockImplementation(async (url) => {
      if (String(url).includes("delay-processor")) await new Promise(() => {});
    });
    const { result } = renderHook(() => useEffectsNodes(ctx));
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    expect(result.current.delayNode).toBeNull();
    expect(result.current.reverbNode?.connect).toHaveBeenCalledWith(result.current.reverbToneFilter);
  });

  it.each(["download", "decode"])("keeps dry sound and delay wired after impulse response %s failure", async (failure) => {
    const ctx = testContext();
    if (failure === "download") fetchMock.mockImplementation(async (input) => {
      if (String(input).includes(".wav")) throw new Error("missing impulse");
      return new Response(new ArrayBuffer(16));
    });
    else vi.mocked(ctx.decodeAudioData).mockRejectedValueOnce(new Error("bad impulse"));
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.engineError).toContain("Reverb could not load"));
    await waitFor(() => expect(result.current.delayNode).not.toBeNull());
    expect(result.current.dryGain?.connect).toHaveBeenCalledWith(result.current.masterGain);
    expect(result.current.delayMixGain?.connect).toHaveBeenCalledWith(result.current.delayNode);
  });

  it("uses a native delay with a visible warning if its worklet fails", async () => {
    const ctx = testContext();
    vi.mocked(ctx.audioWorklet.addModule).mockImplementation(async (url) => {
      if (String(url).includes("delay-processor")) throw new Error("missing delay");
    });
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.engineError).toContain("basic delay"));
    expect(result.current.delayNode).not.toBeNull();
    expect(result.current.delayMixGain?.connect).toHaveBeenCalledWith(result.current.delayNode);
  });

  it("bypasses filter failures, surfaces the error, and does not lose the output path", async () => {
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.filterNode).not.toBeNull());
    act(() => filterWorklet()!.onprocessorerror?.());
    await waitFor(() => expect(result.current.engineError).toContain("filter is unavailable"));
    expect(result.current.filterNode).toBeNull();
    expect(result.current.mixerNode?.connect).toHaveBeenLastCalledWith(result.current.loudnessEnvelopeGain);
    expect(result.current.dryGain?.connect).toHaveBeenCalledWith(result.current.masterGain);
  });

  it("disconnects a failed delay processor while preserving dry sound and reverb", async () => {
    const ctx = testContext();
    const { result } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    await waitFor(() => expect(result.current.delayNode).not.toBeNull());
    const reverb = result.current.reverbNode;
    const delay = TestWorklet.instances.find((node) => node.processor === "delay-processor")!;
    act(() => delay.onprocessorerror?.());
    expect(result.current.delayNode).toBeNull();
    expect(result.current.engineError).toContain("Delay stopped working");
    expect(result.current.reverbNode).toBe(reverb);
    expect(result.current.delayMixGain?.disconnect).toHaveBeenCalled();
    expect(result.current.dryGain?.connect).toHaveBeenCalledWith(result.current.masterGain);
  });

  it("does not reconnect a filter that finishes after unmount", async () => {
    TestWorklet.acknowledge = false;
    const ctx = testContext();
    const { unmount } = renderHook(() => useAudioNodes(ctx));
    await waitFor(() => expect(filterWorklet()).toBeDefined());
    const node = filterWorklet()!;
    unmount();
    await act(async () => node.message({ type: "filter-ready" }));
    expect(node.connect).not.toHaveBeenCalled();
  });

  it("cancels effect downloads and never creates nodes from stale results after unmount", async () => {
    const ctx = testContext();
    const module = deferred<void>();
    const impulse = deferred<Response>();
    vi.mocked(ctx.audioWorklet.addModule).mockReturnValue(module.promise);
    fetchMock.mockReturnValue(impulse.promise);
    const { result, unmount } = renderHook(() => useEffectsNodes(ctx));
    const dry = result.current.dryGain;
    unmount();
    await act(async () => { module.resolve(); impulse.resolve(new Response(new ArrayBuffer(16))); });
    expect(TestWorklet.instances).toHaveLength(0);
    expect(ctx.decodeAudioData).not.toHaveBeenCalled();
    expect(dry?.disconnect).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) }));
  });

  it("discards slow decode results when the AudioContext changes", async () => {
    const old = testContext();
    const next = testContext();
    const decode = deferred<AudioBuffer>();
    vi.mocked(old.decodeAudioData).mockReturnValue(decode.promise);
    const { result, rerender } = renderHook(({ ctx }) => useEffectsNodes(ctx), { initialProps: { ctx: old } });
    await waitFor(() => expect(old.decodeAudioData).toHaveBeenCalled());
    rerender({ ctx: next });
    await waitFor(() => expect(result.current.reverbNode).not.toBeNull());
    const current = result.current.reverbNode;
    await act(async () => decode.resolve(await new OfflineAudioContext(1, 128, 44100).startRendering()));
    expect(old.createConvolver).not.toHaveBeenCalled();
    expect(result.current.reverbNode).toBe(current);
  });

  it("deduplicates filter initialization under StrictMode and disconnects on teardown", async () => {
    const ctx = testContext();
    const { result, unmount } = renderHook(() => useAudioNodes(ctx), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.filterNode).not.toBeNull());
    expect(TestWorklet.instances.filter((node) => node.processor.includes("huovilainen"))).toHaveLength(1);
    const dry = result.current.dryGain;
    unmount();
    expect(dry?.disconnect).toHaveBeenCalled();
  });
});


describe("queued filter envelope lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSynthStore.setState({ filterModulationOn: true });
  });

  function readyEnvelope() {
    const context = testContext();
    const node = new AudioWorkletNode(context, "test-filter");
    const hook = renderHook(() => useFilterEnvelope({ audioContext: context, filterNode: node }));
    return { ...hook, node };
  }

  it.each([false, true])("sends a short note's attack then release synchronously (modulation %s)", modulation => {
    useSynthStore.setState({ filterModulationOn: modulation });
    const { result, node } = readyEnvelope();
    act(() => { result.current.triggerAttack("G4"); result.current.triggerRelease("G4"); });
    const calls = vi.mocked(node.port.postMessage).mock.calls.map(([message]) => message);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveProperty("envelopeAttack");
    expect(calls[1]).toHaveProperty("envelopeRelease");
    expect(calls[0].forModulation).toBe(modulation ? true : undefined);
    expect(calls[1].forModulation).toBe(modulation ? true : undefined);
    act(() => vi.advanceTimersByTime(500));
    expect(node.port.postMessage).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("delivers every rapid retrigger with its own tracking before React commits", () => {
    useSynthStore.setState({ activeKeys: "G4", filterCutoff: createFilterCutoffRange(-2), keyboardControl1: true, keyboardControl2: true });
    const { result, node } = readyEnvelope();
    act(() => { result.current.triggerAttack("G4"); result.current.triggerAttack("C5"); result.current.triggerAttack("G4"); });
    expect(node.port.postMessage).toHaveBeenCalledTimes(3);
    const messages = vi.mocked(node.port.postMessage).mock.calls.map(([message]) => message);
    expect(messages.map(message => message.envelopeAttack.startCutoff)).toEqual([
      calculateKeyboardControlledCutoff(-2, (7 / 12) * (1 + (7 / 12) * .25)),
      calculateKeyboardControlledCutoff(-2, 1.25),
      calculateKeyboardControlledCutoff(-2, (7 / 12) * (1 + (7 / 12) * .25)),
    ]);
    act(() => vi.advanceTimersByTime(500));
    expect(node.port.postMessage).toHaveBeenCalledTimes(3);
  });

  it.each(["context", "node", "unmount", "mode"])("cannot emit another attack after %s replacement/cleanup", change => {
    const context = testContext();
    const node = new AudioWorkletNode(context, "test-filter");
    const { result, rerender, unmount } = renderHook(({ ctx, filter }) => useFilterEnvelope({ audioContext: ctx, filterNode: filter }), {
      initialProps: { ctx: context, filter: node },
    });
    act(() => result.current.triggerAttack("G4"));
    expect(node.port.postMessage).toHaveBeenCalledTimes(1);
    if (change === "unmount") unmount();
    else if (change === "mode") act(() => useSynthStore.setState({ filterModulationOn: false }));
    else {
      const nextContext = change === "context" ? testContext() : context;
      const nextNode = new AudioWorkletNode(nextContext, "replacement-filter");
      rerender({ ctx: nextContext, filter: nextNode });
      expect(nextNode.port.postMessage).not.toHaveBeenCalled();
    }
    act(() => vi.advanceTimersByTime(500));
    expect(node.port.postMessage).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([false, true])("forgets a released readiness request without replay (StrictMode %s)", strict => {
    const context = testContext();
    const initialProps: { filter: AudioWorkletNode | null } = { filter: null };
    const { result, rerender } = renderHook(({ filter }) => useFilterEnvelope({ audioContext: context, filterNode: filter }), {
      initialProps, wrapper: strict ? StrictMode : undefined,
    });
    act(() => { result.current.triggerAttack("G4"); result.current.triggerRelease("G4"); });
    const node = new AudioWorkletNode(context, "test-filter");
    rerender({ filter: node });
    act(() => vi.advanceTimersByTime(500));
    expect(node.port.postMessage).not.toHaveBeenCalled();
  });

  it("does not carry a pending note into a replacement AudioContext", () => {
    const context = testContext();
    const initialProps: { ctx: AudioContext; filter: AudioWorkletNode | null } = { ctx: context, filter: null };
    const { result, rerender } = renderHook(({ ctx, filter }) => useFilterEnvelope({ audioContext: ctx, filterNode: filter }), { initialProps });
    act(() => result.current.triggerAttack());
    const nextContext = testContext();
    const node = new AudioWorkletNode(nextContext, "replacement-filter");
    rerender({ ctx: nextContext, filter: node });
    act(() => vi.advanceTimersByTime(250));
    expect(node.port.postMessage).not.toHaveBeenCalled();
  });
});


it.each([false, true])("retains the latest queued note payload at readiness (modulation %s)", modulation => {
  vi.useFakeTimers();
  useSynthStore.setState({ activeKeys: "G4", filterCutoff: createFilterCutoffRange(-2), filterModulationOn: modulation,
    keyboardControl1: true, keyboardControl2: true });
  const context = testContext();
  const initialProps: { filter: AudioWorkletNode | null } = { filter: null };
  const { result, rerender } = renderHook(({ filter }) => useFilterEnvelope({ audioContext: context, filterNode: filter }), { initialProps });
  act(() => { result.current.triggerAttack("G4"); result.current.triggerAttack("C5"); });
  const node = new AudioWorkletNode(context, "test-filter"); rerender({ filter: node });
  expect(node.port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ envelopeAttack: expect.objectContaining({
    startCutoff: calculateKeyboardControlledCutoff(-2, 1.25),
  }), noteOctaves: 1 }));
});


it("keeps filter sampling phase through note/parameter edits and never writes cutoff or envelope lifecycle", () => {
  vi.useFakeTimers();
  const context = testContext(), node = new AudioWorkletNode(context, "test-filter");
  useSynthStore.setState({ filterModulationOn: true });
  const source = vi.fn(() => .25);
  const hook = renderHook(() => {
    useFilterParameters({ audioContext: context, filterNode: node });
    useFilterModulation({ audioContext: context, filterNode: node, getModSignal: source });
    return useFilterEnvelope({ audioContext: context, filterNode: node });
  });
  act(() => hook.result.current.triggerAttack("C5"));
  act(() => vi.advanceTimersByTime(16));
  expect(source).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(4));
  act(() => useSynthStore.setState({ activeKeys: "G4", modWheel: createModWheelRange(25) }));
  expect(source).toHaveBeenCalledTimes(1);
  expect(node.port.postMessage).toHaveBeenLastCalledWith({ filterModulation: { enabled: true, signal: .25, wheel: 25 } });
  act(() => vi.advanceTimersByTime(12));
  expect(source).toHaveBeenCalledTimes(2);
  const messages = vi.mocked(node.port.postMessage).mock.calls.map(([m]) => m);
  expect(messages.some(m => "cutOff" in m || "setEnvelopeActive" in m)).toBe(false);
  expect(messages.filter(m => m.envelopeAttack)).toHaveLength(1);
  expect(messages.filter(m => m.filterControls)).toHaveLength(1);
  act(() => hook.result.current.triggerRelease("C5"));
  act(() => useSynthStore.setState({ filterModulationOn: false }));
  const calls = source.mock.calls.length;
  act(() => vi.advanceTimersByTime(100));expect(source).toHaveBeenCalledTimes(calls);
  hook.unmount();expect(vi.getTimerCount()).toBe(0);
});


it.each([false, true])("resends changed filter controls without note state or contour retrigger (modulation %s)", modulation => {
  useSynthStore.setState({ filterModulationOn: modulation });
  const context = testContext(), node = new AudioWorkletNode(context, "test-filter");
  const hook = renderHook(() => useFilterParameters({ audioContext: context, filterNode: node }));
  const controls = () => vi.mocked(node.port.postMessage).mock.calls.map(([m]) => m).filter(m => m.filterControls);
  const expectControls = (count: number) => {
    const state = useSynthStore.getState();
    expect(controls()).toHaveLength(count);
    expect(controls()[controls().length - 1]).toEqual({ filterControls: { cutoff: state.filterCutoff, contour: state.filterContourAmount,
      keyboardControl1: state.keyboardControl1, keyboardControl2: state.keyboardControl2 } });
  };
  expectControls(1);
  act(() => useSynthStore.setState({ filterCutoff: createFilterCutoffRange(-3) }));expectControls(2);
  act(() => useSynthStore.setState({ filterContourAmount: createFilterContourRange(8) }));expectControls(3);
  act(() => useSynthStore.setState({ keyboardControl1: !useSynthStore.getState().keyboardControl1 }));expectControls(4);
  act(() => useSynthStore.setState({ keyboardControl2: !useSynthStore.getState().keyboardControl2 }));expectControls(5);
  act(() => useSynthStore.setState({ activeKeys: "C5" }));expectControls(5);
  expect(vi.mocked(node.port.postMessage).mock.calls.some(([m]) => m.envelopeAttack || m.envelopeRelease || m.noteTracking || "noteOctaves" in m)).toBe(false);
  hook.unmount();
});

it("changes the modulation source without restarting its sampler or drawing an extra sample", () => {
  vi.useFakeTimers();useSynthStore.setState({ filterModulationOn: true, modWheel: createModWheelRange(50) });
  const context = testContext(), node = new AudioWorkletNode(context, "test-filter");
  const first = vi.fn(() => .25), second = vi.fn(() => -.75);
  const hook = renderHook(({ source }) => useFilterModulation({ audioContext: context, filterNode: node, getModSignal: source }), { initialProps: { source: first } });
  act(() => vi.advanceTimersByTime(16));expect(first).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(4));
  const writes = vi.mocked(node.port.postMessage).mock.calls.length;
  hook.rerender({ source: second });
  expect(second).not.toHaveBeenCalled();expect(node.port.postMessage).toHaveBeenCalledTimes(writes);
  act(() => vi.advanceTimersByTime(11));expect(second).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));expect(second).toHaveBeenCalledTimes(1);expect(first).toHaveBeenCalledTimes(1);
  expect(node.port.postMessage).toHaveBeenLastCalledWith({ filterModulation: { enabled: true, signal: -.75, wheel: 50 } });
  hook.unmount();act(() => vi.advanceTimersByTime(100));expect(second).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
});

// Current protocol: noteOctaves/noteTracking own WASM tracking; legacy release
// targetCutoff is not a second cutoff target and must not be revived as one.
describe("Phase 5 closing tracking contracts", () => {
  it.each([ ["F#2",-1.5], ["C4",0], ["C#4",1/12], ["C6",2] ] as const)("supplies exact owned octaves for %s and emits only contour lifecycle events", (note,octaves) => {
    useSynthStore.setState({keyboardControl1:true,keyboardControl2:true,filterContourAmount:createFilterContourRange(5)});
    const context=testContext(),node=new AudioWorkletNode(context,"test-filter");
    const h=renderHook(()=>useFilterEnvelope({audioContext:context,filterNode:node}));
    act(()=>{h.result.current.triggerAttack(note);h.result.current.triggerRelease(note);});
    const calls=vi.mocked(node.port.postMessage).mock.calls.map(([m])=>m);
    expect(calls).toHaveLength(2);
    expect(calls[0].noteOctaves).toBeCloseTo(octaves,12);
    expect(calls[0].envelopeAttack).toBeDefined();expect(calls[1].envelopeRelease).toBeDefined();
    expect(calls.every(m=>!m.filterControls&&!m.noteTracking&&m.type!=="parameter-update"&&m.setEnvelopeCutoff===undefined)).toBe(true);
  });
  it.each(["C#4",null])("uses rendered-note fallback %s when the caller omits a note", note => {
    useSynthStore.setState({activeKeys:note,filterContourAmount:createFilterContourRange(0)});
    const context=testContext(),node=new AudioWorkletNode(context,"test-filter");
    const h=renderHook(()=>useFilterEnvelope({audioContext:context,filterNode:node}));
    act(()=>h.result.current.triggerAttack());
    const calls=vi.mocked(node.port.postMessage).mock.calls.map(([m])=>m);
    expect(calls).toHaveLength(1);expect(calls[0].noteTracking.octaves).toBeCloseTo(note?1/12:0,12);
  });
});
