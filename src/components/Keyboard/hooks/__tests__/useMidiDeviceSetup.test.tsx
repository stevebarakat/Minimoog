import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useMidiDeviceSetup } from "../useMidiDeviceSetup";

type Message = { data: Uint8Array };
type Input = { id: string; name: string; type: "input"; state: "connected" | "disconnected"; onmidimessage: ((message: Message) => void) | null };
type Port = Pick<Input, "id" | "name" | "state"> & { type: "input" | "output" };
type Access = { inputs: Map<string, Input>; onstatechange: ((event: { port: Port }) => void) | null };
const input = (id = "first"): Input => ({ id, name: id, type: "input", state: "connected", onmidimessage: null });
const access = (...ports: Input[]): Access => ({ inputs: new Map(ports.map(port => [port.id, port])), onstatechange: null });
const note: Message = { data: new Uint8Array([0x90, 67, 100]) };
const flush = async () => { await act(async () => { await Promise.resolve(); }); };
function pending() {
  let resolve!: (value: Access) => void, reject!: (error: Error) => void;
  const promise = new Promise<Access>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function mount(strict = false) {
  const message = vi.fn(), release = vi.fn();
  const hook = renderHook(() => useMidiDeviceSetup(message, release, false), { reactStrictMode: strict });
  return { ...hook, message, release };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([false, true])("binds one live handler through reconnects (StrictMode %s)", async strict => {
  const first = input(), a = access(first);
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(a);
  const h = mount(strict); await flush(); const old = first.onmidimessage!;
  act(() => old(note)); expect(h.message).toHaveBeenCalledTimes(1);
  act(() => { first.state = "disconnected"; a.onstatechange!({ port: first }); });
  expect(first.onmidimessage).toBeNull(); expect(h.release).toHaveBeenCalledExactlyOnceWith(first.id);
  act(() => { a.onstatechange!({ port: first }); old(note); });
  expect(h.release).toHaveBeenCalledTimes(1); expect(h.message).toHaveBeenCalledTimes(1);
  for (let n = 0; n < 3; n++) {
    const replacement = input();
    act(() => { a.onstatechange!({ port: replacement }); a.onstatechange!({ port: replacement }); });
    const handler = replacement.onmidimessage!;
    act(() => { first.state = "disconnected"; a.onstatechange!({ port: first }); old(note); handler(note); });
    expect(h.message).toHaveBeenCalledTimes(n + 2);
    act(() => { replacement.state = "disconnected"; a.onstatechange!({ port: replacement }); });
    expect(replacement.onmidimessage).toBeNull();
    act(() => handler(note)); expect(h.message).toHaveBeenCalledTimes(n + 2);
  }
  expect(h.release).toHaveBeenCalledTimes(4);
});

it("replaces an active port object and ignores its late disconnect", async () => {
  const first = input(), a = access(first);
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(a);
  const h = mount(); await flush(); const stale = first.onmidimessage!, replacement = input();
  act(() => a.onstatechange!({ port: replacement }));
  expect(first.onmidimessage).toBeNull(); expect(h.release).toHaveBeenCalledExactlyOnceWith(first.id);
  act(() => { first.state = "disconnected"; a.onstatechange!({ port: first }); stale(note); replacement.onmidimessage!(note); });
  expect(h.release).toHaveBeenCalledTimes(1); expect(h.message).toHaveBeenCalledExactlyOnceWith(note, first.id);
});

it("does not let old teardown remove a newer owner's callbacks", async () => {
  const port = input(), a = access(port);
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(a);
  const old = mount(); await flush(); const staleMessage = port.onmidimessage!, staleState = a.onstatechange!;
  const newer = mount(); await flush(); const message = port.onmidimessage, state = a.onstatechange;
  old.unmount(); expect(port.onmidimessage).toBe(message); expect(a.onstatechange).toBe(state);
  act(() => { staleMessage(note); staleState({ port: { ...port, state: "disconnected" } }); port.onmidimessage!(note); });
  expect(old.message).not.toHaveBeenCalled(); expect(old.release).not.toHaveBeenCalled();
  expect(newer.message).toHaveBeenCalledExactlyOnceWith(note, port.id); expect(newer.release).not.toHaveBeenCalled();
  newer.unmount(); expect(port.onmidimessage).toBeNull(); expect(a.onstatechange).toBeNull();
});

it.each(["resolve", "reject"] as const)("ignores pending permission %s after unmount", async outcome => {
  const request = pending(), port = input(), a = access(port);
  vi.spyOn(navigator.midi!, "requestAccess").mockReturnValue(request.promise);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const h = mount(); h.unmount();
  await act(async () => { if (outcome === "resolve") request.resolve(a); else request.reject(new Error("late failure")); });
  expect(a.onstatechange).toBeNull(); expect(port.onmidimessage).toBeNull();
  expect(h.message).not.toHaveBeenCalled(); expect(h.release).not.toHaveBeenCalled(); expect(log).not.toHaveBeenCalled();
});

it("ignores the first StrictMode request when it resolves after the second", async () => {
  const first = pending(), second = pending(), port = input(), a = access(port);
  vi.spyOn(navigator.midi!, "requestAccess").mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const h = mount(true);
  await act(async () => { second.resolve(a); }); const handler = port.onmidimessage, changed = a.onstatechange;
  await act(async () => { first.resolve(a); });
  expect(port.onmidimessage).toBe(handler); expect(a.onstatechange).toBe(changed);
  act(() => handler!(note)); expect(h.message).toHaveBeenCalledExactlyOnceWith(note, port.id);
});

it("cancels a retired mount's pending request without disturbing a remount", async () => {
  const request = pending(), port = input(), a = access(port);
  vi.spyOn(navigator.midi!, "requestAccess").mockReturnValueOnce(request.promise).mockResolvedValue(a);
  const old = mount(); old.unmount(); const newer = mount(); await flush();
  const handler = port.onmidimessage, state = a.onstatechange;
  await act(async () => { request.resolve(a); });
  expect(port.onmidimessage).toBe(handler); expect(a.onstatechange).toBe(state);
  act(() => handler!(note)); expect(old.message).not.toHaveBeenCalled(); expect(newer.message).toHaveBeenCalledTimes(1);
});

it("ignores callbacks retained through unmount, including retry controls", async () => {
  const port = input(), a = access(port), request = vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(a);
  const h = mount(); await flush(); const message = port.onmidimessage!, state = a.onstatechange!, controls = h.result.current;
  h.unmount();
  act(() => { message(note); state({ port: { ...port, state: "disconnected" } }); controls.retryMidiAccess(); controls.resetMidiState(); });
  expect(h.message).not.toHaveBeenCalled(); expect(h.release).not.toHaveBeenCalled(); expect(request).toHaveBeenCalledTimes(1);
  expect(port.onmidimessage).toBeNull(); expect(a.onstatechange).toBeNull();
});


it("releases owned registrations when a live adapter becomes disabled", async () => {
  const port = input(), a = access(port), message = vi.fn(), release = vi.fn();
  vi.spyOn(navigator.midi!, "requestAccess").mockResolvedValue(a);
  const h = renderHook(({ mobile }) => useMidiDeviceSetup(message, release, mobile), { initialProps: { mobile: false } });
  await flush(); const old = port.onmidimessage!;
  h.rerender({ mobile: true });
  expect(release).toHaveBeenCalledExactlyOnceWith(port.id);
  expect(port.onmidimessage).toBeNull(); expect(a.onstatechange).toBeNull();
  act(() => old(note)); expect(message).not.toHaveBeenCalled();
});

it('publishes pending, connected, disconnect and retry feedback without another subscription owner', async()=>{
 const p=pending(),port=input(),a=access(port);
 vi.spyOn(navigator.midi!,'requestAccess').mockReturnValueOnce(p.promise).mockResolvedValue(a);
 const h=mount();expect(h.result.current.isRetrying).toBe(true);
 await act(async()=>p.resolve(a));expect(h.result.current.connectedInputs).toBe(1);expect(h.result.current.isRetrying).toBe(false);
 act(()=>{port.state='disconnected';a.onstatechange!({port});});expect(h.result.current.connectedInputs).toBe(0);
 act(()=>h.result.current.resetMidiState());await flush();expect(h.result.current.permissionState).toBe('granted');
 h.unmount();expect(port.onmidimessage).toBeNull();
});
