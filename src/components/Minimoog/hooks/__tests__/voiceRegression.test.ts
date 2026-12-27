import { StrictMode, useRef, useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { initializeNodePool, disposeNodePool } from "@/utils/nodePoolingUtils";
import { calculateGlideTime, mapEnvelopeTime } from "@/utils";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { type OscillatorFactoryConfig, useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useKeyboardHandlers } from "@/components/Keyboard/hooks/useKeyboardHandlers";
import { useMidiMessageHandler } from "@/components/Keyboard/hooks/useMidiMessageHandler";
import type { Note } from "@/types/note";
import { useEnvelopes } from "../useEnvelopes";

vi.mock("@/store/synthStore", () => ({ useSynthStore: Object.assign(vi.fn(), { getState: vi.fn() }) }));

function setup(overrides: Parameters<typeof createMockStore>[0] = {}, strict = false, modulation?: OscillatorFactoryConfig["oscillatorModulation"]) {
  const state = createMockStore({ decaySwitchOn: true, ...overrides });
  vi.mocked(useSynthStore).mockImplementation((selector?: (store: ReturnType<typeof createMockStore>) => unknown) =>
    selector ? selector(state) : state
  );
  vi.mocked(useSynthStore.getState).mockReturnValue(state);
  const audio = recordingAudioContext();
  const mixer = audio.context.createGain();
  const vca = audio.context.createGain();
  vca.gain.value = 0;
  mixer.connect(vca);
  vca.connect(audio.context.destination);
  const filter = { triggerAttack: vi.fn(), triggerRelease: vi.fn() };
  const { result, rerender, unmount } = renderHook(({ context, mixerNode, vcaNode }) => {
    const factory = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
      oscillatorKey, detuneCents: 0, volumeBoost: 1, oscillatorModulation: modulation,
      createOscillator: (config: Parameters<typeof createBaseOscillator>[0], output?: AudioNode) =>
        createBaseOscillator(config, () => { throw new Error("Custom wave not used by this fixture"); }, output),
    });
    const osc1 = useOscillatorFactory(context, mixerNode, factory("oscillator1"));
    const osc2 = useOscillatorFactory(context, mixerNode, factory("oscillator2"));
    const osc3 = useOscillatorFactory(context, mixerNode, factory("oscillator3"));
    const synth = useEnvelopes({ audioContext: context, loudnessEnvelopeGain: vcaNode,
      osc1, osc2, osc3, filterNode: null, filterEnvelope: filter });
    const [active, setActive] = useState<string | null>(null);
    const pressed = useRef<string[]>([]);
    const keyboard = useKeyboardHandlers({
      isMouseDown: false, setIsMouseDown: () => {}, pressedKeysRef: pressed,
      setPressedKeys: (update) => { pressed.current = typeof update === "function" ? update(pressed.current) : update; },
      synth, activeKeys: active, onKeyDown: setActive,
      onKeyUp: (note) => setActive((current) => current === note ? null : current),
      onMouseDown: () => {}, onMouseUp: () => {}, isDisabled: false,
    });
    return { synth, keyboard, pressed };
  }, { initialProps: { context: audio.context, mixerNode: mixer, vcaNode: vca }, wrapper: strict ? StrictMode : undefined });
  const advance = (ms: number) => act(() => audio.advance(ms));
  const attack = (note = "A4") => act(() => result.current.synth.triggerAttack(note));
  const release = () => act(() => result.current.synth.triggerRelease());
  const press = (note: string) => act(() => result.current.keyboard.handleKeyPress(note));
  const lift = (note: string) => act(() => result.current.keyboard.handleKeyRelease(note));
  const gain = audio.param(vca.gain);
  // Exact schedule assertions use at(time); native-style .value is only the
  // last render-published snapshot, not an oracle for an interruption/deadline.
  // Topological audibility proxy only: a running oscillator routed to an open
  // VCA. No waveform, filter, effects, noise or external input is rendered.
  const sounding = () => [...audio.running].filter((osc) =>
    [...(audio.edges.get(osc) ?? [])].some((gainNode) =>
      audio.edges.get(gainNode)?.has(mixer)) && gain.at(audio.context.currentTime) > 0
  ).length;
  const settle = () => advance(Math.ceil((mapEnvelopeTime(state.loudnessAttack) + mapEnvelopeTime(state.loudnessDecay)) * 1000));
  const tailMs = Math.ceil((0.002 + mapEnvelopeTime(state.loudnessDecay)) * 1000);
  return { ...audio, rerender, unmount, state, mixer, vca, gain, filter, result, advance, attack, release, press, lift, sounding, settle, tailMs };
}

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error");
  vi.useFakeTimers();
  // Keep the real pool enabled: leaked active gains must not be hidden by a
  // mocked allocator. Its maintenance interval is not part of a note cycle.
  initializeNodePool({ cleanupInterval: 30000 });
});
afterEach(() => {
  cleanup();
  disposeNodePool();
  vi.useRealTimers();
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});

describe("voice regression contracts", () => {
  it("note-on wires and starts three oscillators and schedules attack/decay", () => {
    const h = setup();
    h.attack();
    expect(h.oscillators).toHaveLength(3);
    expect(h.running.size).toBe(3);
    for (const osc of h.oscillators) {
      const [gain] = h.edges.get(osc)!;
      expect(h.edges.get(gain)).toEqual(new Set([h.mixer]));
      expect(h.param(osc.frequency).calls.slice(-1)[0]).toMatchObject({ method: "linear", time: 0.005 });
    }
    expect(h.gain.calls).toEqual([
      { method: "set", value: 0, time: 0 }, // Native value setter also schedules.
      { method: "hold", time: 0 }, { method: "set", value: 0, time: 0 },
      { method: "linear", value: 1, time: mapEnvelopeTime(h.state.loudnessAttack) },
      { method: "linear", value: 0.8, time: mapEnvelopeTime(h.state.loudnessAttack) + mapEnvelopeTime(h.state.loudnessDecay) },
    ]);
    expect(h.filter.triggerAttack).toHaveBeenCalledOnce();
    h.settle();
    expect(h.sounding()).toBe(3);
  });

  it("note-off schedules zero and is silent after the release deadline", () => {
    const h = setup();
    h.attack(); h.settle();
    const now = h.context.currentTime;
    h.release();
    expect(h.filter.triggerRelease).toHaveBeenCalledOnce();
    expect(h.gain.calls.slice(-3)).toEqual([
      { method: "hold", time: now }, { method: "set", value: 0.8, time: now },
      { method: "linear", value: 0, time: now + 0.002 + mapEnvelopeTime(h.state.loudnessDecay) },
    ]);
    h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    expect(h.sounding()).toBe(0);
  });

  it("legato hands back to the held key and glides on the same nodes", () => {
    const h = setup({ glideOn: true });
    h.press("A4"); h.advance(5);
    const original = [...h.oscillators];
    h.advance(20); h.press("B4"); h.advance(5);
    h.lift("B4");
    expect(h.result.current.pressed.current).toEqual(["A4"]);
    h.advance(Math.ceil(calculateGlideTime(h.state.glideTime) * 1000));
    // Oscillator 1's current 8-foot range maps A4 (440 Hz) to 440 Hz.
    expect(h.param(original[0].frequency).at(h.context.currentTime), "glide handover returns to held A4").toBe(440);
    expect(h.oscillators).toEqual(original);
    expect(h.graphEvents.filter((event) => event.kind === "stop")).toEqual([]);
    h.lift("A4"); h.advance(h.tailMs);
    expect(h.sounding()).toBe(0);
  });

  it("hands back to a held key after a non-glide retrigger", () => {
    const h = setup();
    h.press("A4"); h.advance(5);
    h.press("B4"); h.advance(5);
    h.lift("B4");
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(3);
    h.advance(10);
    expect(h.result.current.pressed.current).toEqual(["A4"]);
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(3);
    expect(h.param(h.oscillators[h.oscillators.length - 3].frequency).calls.slice(-1)[0]).toMatchObject({ value: 440 });
    h.lift("A4"); h.advance(h.tailMs);
    expect(h.sounding()).toBe(0);
  });

  it("glide schedules the previous pitch to the next at the mapped deadline", () => {
    const h = setup({ glideOn: true });
    h.attack("A4"); h.advance(20);
    const osc = h.oscillators[0];
    const now = h.context.currentTime;
    h.attack("B4");
    expect(h.oscillators).toHaveLength(3);
    const schedule = h.param(osc.frequency).calls.slice(-3);
    expect(schedule).toEqual([
      { method: "hold", time: now }, { method: "set", value: 440, time: now },
      { method: "linear", value: 440 * 2 ** (2 / 12), time: now + calculateGlideTime(h.state.glideTime) },
    ]);
  });

  it.each([false, true])("keeps sources alive until the VCA reaches zero (decay switch %s)", (decaySwitchOn) => {
    const h = setup({ decaySwitchOn });
    h.attack(); h.settle(); h.release();
    expect(h.gain.at(h.context.currentTime)).toBe(0.8);
    expect(h.gain.calls.slice(-1)[0]).toMatchObject({ method: "linear", value: 0 });
    expect(h.running.size, "release tail sources must remain running").toBe(3);
    h.advance(Math.ceil((h.gain.calls.slice(-1)[0].time - h.context.currentTime) * 1000));
    expect(h.sounding()).toBe(0);
  });

  it("a release timer cannot stop a newly retriggered note", () => {
    const h = setup();
    h.attack(); h.settle(); h.release();
    h.advance(1); h.attack("B4");
    expect(h.sounding()).toBe(3);
    h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBeGreaterThan(0);
    expect(h.sounding(), "new note survives the previous release deadline").toBe(3);
  });

  it.each([false, true])("hold A, tap B, release both within 15 ms stays silent (glide %s)", (glideOn) => {
    const h = setup({ glideOn });
    h.press("A4"); h.advance(5); h.settle();
    h.press("B4"); h.advance(1); h.lift("B4");
    h.advance(1); h.lift("A4");
    expect(h.result.current.pressed.current).toEqual([]);
    // No input gate: only the audio envelope release remains.
    h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    expect(h.sounding()).toBe(0);
    const attacks = h.filter.triggerAttack.mock.calls.length;
    h.advance(h.tailMs);
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(attacks);
    expect(h.sounding()).toBe(0);
  });

  it("keeps oscillator creation flat over 100 notes", () => {
    const h = setup();
    h.attack(); h.settle(); h.release(); h.advance(h.tailMs);
    const initialCount = h.oscillators.length;
    for (let i = 1; i < 100; i++) {
      h.attack(i % 2 ? "B4" : "A4"); h.release(); h.advance(h.tailMs);
    }
    expect(h.oscillators.length, "oscillator allocation after 100 notes").toBe(initialCount);
  });

  it.each(["creation", "connections"])("keeps gain %s flat over 100 notes", (contract) => {
    const h = setup();
    h.attack(); h.release(); h.advance(h.tailMs);
    const initialCount = h.gains.length;
    for (let i = 1; i < 100; i++) {
      h.attack(); h.release(); h.advance(h.tailMs);
    }
    if (contract === "creation") {
      expect(h.gains.length, "gain allocation after 100 notes").toBe(initialCount);
    } else {
      expect(h.gains.filter((node) => h.edges.get(node)?.has(h.mixer)), "retained mixer input gains after 100 notes").toHaveLength(3);
    }
  });
});


describe("persistent graph and input ownership", () => {
  it.each([false, true])("owns exactly three live voices and disposes every voice edge (StrictMode %s)", (strict) => {
    const h = setup({}, strict);
    expect(h.running.size).toBe(3);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    const initial = h.graphEvents.length;
    for (let i = 0; i < 100; i++) {
      h.attack(i % 2 ? "A4" : "B4"); h.release(); h.advance(h.tailMs);
    }
    expect(h.graphEvents).toHaveLength(initial);
    expect(h.running.size).toBe(3);
    h.unmount();
    expect(h.running.size).toBe(0);
    for (const node of [...h.oscillators, ...h.gains.filter((node) => node !== h.mixer && node !== h.vca)]) {
      expect(h.edges.get(node)?.size).toBe(0);
    }
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    for (const node of h.oscillators) {
      expect(h.graphEvents.filter((event) => event.node === node && event.kind === "start")).toHaveLength(1);
      expect(h.graphEvents.filter((event) => event.node === node && event.kind === "stop")).toHaveLength(1);
    }
  });

  it.each([false, true])("power cycling reuses the graph and cannot reopen a released gate (decay %s)", (decaySwitchOn) => {
    const h = setup({ decaySwitchOn });
    h.attack(); h.settle();
    const events = [...h.graphEvents];
    Object.defineProperty(h.context, "state", { value: "suspended", configurable: true });
    h.release();
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    Object.defineProperty(h.context, "state", { value: "running", configurable: true });
    h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    expect(h.running.size).toBe(3);
    expect(h.graphEvents).toEqual(events);
  });

  it("context replacement retires old sources and ignores stale attack callbacks", () => {
    const h = setup();
    h.attack(); h.settle();
    const obsolete = h.result.current.synth;
    const next = recordingAudioContext();
    const mixerNode = next.context.createGain();
    const vcaNode = next.context.createGain();
    vcaNode.gain.value = 0;
    h.rerender({ context: next.context, mixerNode, vcaNode });
    expect(h.running.size).toBe(0);
    expect(next.running.size).toBe(3);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    expect(next.param(vcaNode.gain).at(next.context.currentTime)).toBe(0);
    act(() => obsolete.triggerAttack("B4"));
    expect(h.running.size).toBe(0);
    expect(next.param(vcaNode.gain).at(next.context.currentTime)).toBe(0);
    h.unmount();
    expect(next.running.size).toBe(0);
    for (const osc of next.oscillators) expect(next.edges.get(osc)?.size).toBe(0);
  });

  it("separates pointer and QWERTY ownership of the same note", () => {
    const h = setup();
    act(() => h.result.current.keyboard.handleKeyPress("A4", "keyboard"));
    h.press("A4"); h.advance(10);
    h.lift("A4");
    expect(h.result.current.pressed.current).toEqual(["A4"]);
    expect(h.filter.triggerRelease).not.toHaveBeenCalled();
    act(() => h.result.current.keyboard.handleKeyRelease("A4", "keyboard"));
    h.advance(h.tailMs);
    expect(h.result.current.pressed.current).toEqual([]);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
  });

  it("keyboard blur releases its owners while a MIDI note remains held", () => {
    const h = setup();
    h.press("A4");
    act(() => h.result.current.synth.noteOn?.("B4", "midi"));
    act(() => h.result.current.keyboard.cleanupStuckKeys());
    expect(h.result.current.pressed.current).toEqual([]);
    expect(h.filter.triggerRelease).not.toHaveBeenCalled();
    act(() => h.result.current.synth.noteOff?.("B4", "midi"));
    h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
  });

  it("hands back across pointer and MIDI without releasing the global gate", () => {
    const h = setup();
    h.press("A4");
    act(() => h.result.current.synth.noteOn?.("B4", "midi"));
    act(() => h.result.current.synth.noteOff?.("B4", "midi"));
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(3);
    expect(h.filter.triggerRelease).not.toHaveBeenCalled();
    h.advance(5);
    expect(h.param(h.oscillators[0].frequency).at(h.context.currentTime)).toBe(440);
    h.lift("A4"); h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
  });

  it("keeps OSC3 mixer-enabled independently of keyboard control", () => {
    const h = setup({ osc3Control: false });
    h.attack(); h.settle();
    expect(h.running.size).toBe(3);
    const [gain] = h.edges.get(h.oscillators[2])!;
    const node = h.gains.find((node) => node === gain)!;
    expect(h.param(node.gain).at(h.context.currentTime)).toBeGreaterThan(0);
  });
});


describe("MIDI handovers on the persistent graph", () => {
  it.each([false, true])("handles overlap and velocity-zero release immediately (glide %s)", (glideOn) => {
    const h = setup({ glideOn });
    const active = { current: null as Note | null };
    const held = { current: new Map<string, string>() };
    const { result } = renderHook(() => useMidiMessageHandler({
      synthObjRef: { current: h.result.current.synth }, pressedKeysRef: held,
      setActiveKeysRef: { current: vi.fn() }, activeKeysRef: active,
      pendingMod: { current: null }, pendingPitch: { current: null },
    }));
    const message = (status: number, note: number, velocity: number) => act(() =>
      result.current({ data: new Uint8Array([status, note, velocity]) }));
    h.press("C4");
    message(0x90, 69, 100);
    message(0x90, 71, 100);
    expect(active.current).toBe("B4");
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(3);
    message(0x90, 71, 0);
    expect(active.current).toBe("A4");
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(4);
    message(0x80, 69, 0);
    expect(active.current).toBe("C4");
    expect(h.filter.triggerRelease).not.toHaveBeenCalled();
    h.lift("C4"); h.advance(h.tailMs);
    expect(h.gain.at(h.context.currentTime)).toBe(0);
    expect(h.oscillators).toHaveLength(3);
  });
});


it("registers modulation by voice lifetime, never by note or patch rerender", () => {
  const cleanupModulation = vi.fn();
  const applyModulation = vi.fn(() => cleanupModulation);
  const h = setup({}, false, { applyModulation, cleanupAll: vi.fn(), isModulationActive: true });
  expect(applyModulation).toHaveBeenCalledTimes(3);
  const nodes = [...h.oscillators];
  for (let i = 0; i < 100; i++) { h.attack(); h.release(); }
  h.state.oscillator1 = { ...h.state.oscillator1, enabled: false, waveform: "triangle" };
  h.rerender({ context: h.context, mixerNode: h.mixer, vcaNode: h.vca });
  expect(h.oscillators).toEqual(nodes);
  expect(applyModulation).toHaveBeenCalledTimes(3);
  expect(cleanupModulation).not.toHaveBeenCalled();
  h.unmount();
  expect(cleanupModulation).toHaveBeenCalledTimes(3);
});


it.each([true, false])("holds an interrupted loudness attack/release continuously (native hold %s)", (native) => {
  const h = setup();
  if (!native) Object.defineProperty(h.vca.gain, "cancelAndHoldAtTime", { value: undefined });
  h.attack(); h.advance(10);
  const attackLevel = h.gain.at(h.context.currentTime);
  expect(attackLevel).toBeGreaterThan(0);
  h.release();
  expect(h.gain.at(h.context.currentTime)).toBe(attackLevel);
  h.advance(1);
  const releaseLevel = h.gain.at(h.context.currentTime);
  expect(releaseLevel).toBeLessThan(attackLevel);
  h.attack("B4");
  expect(h.gain.at(h.context.currentTime)).toBe(releaseLevel);
  h.settle();
  expect(h.gain.at(h.context.currentTime)).toBe(0.8);
});

it.each([false, true])("replays only still-held owned notes when the VCA arrives (released %s)", (released) => {
  const h = setup();
  const gain = h.context.createGain(); gain.gain.value = 0;
  const voice = { triggerAttack: vi.fn() };
  const { result, rerender } = renderHook(({ vca }: { vca: GainNode | null }) => useEnvelopes({
    audioContext: h.context, loudnessEnvelopeGain: vca, filterNode: null,
    osc1: voice, osc2: null, osc3: null, filterEnvelope: null,
  }), { initialProps: { vca: null as GainNode | null } });
  act(() => result.current.noteOn?.("A4", "pointer"));
  if (released) act(() => result.current.noteOff?.("A4", "pointer"));
  expect(voice.triggerAttack).not.toHaveBeenCalled();
  rerender({ vca: gain });
  expect(voice.triggerAttack).toHaveBeenCalledTimes(released ? 0 : 1);
});


it.each([true, false])("continues an interrupted glide from its effective pitch (native hold %s)", (native) => {
  const h = setup({ glideOn: true });
  const osc = h.oscillators[0];
  if (!native) Object.defineProperty(osc.frequency, "cancelAndHoldAtTime", { value: undefined });
  h.attack("A4"); h.advance(10);
  h.attack("B4"); h.advance(5);
  const pitch = h.param(osc.frequency).at(h.context.currentTime);
  expect(pitch).toBeGreaterThan(440);
  expect(pitch).toBeLessThan(440 * 2 ** (2 / 12));
  h.attack("C5");
  expect(h.param(osc.frequency).at(h.context.currentTime)).toBe(pitch);
  expect(h.oscillators[0]).toBe(osc);
});


it("publishes the final owned gate even before React refreshes UI callbacks", () => {
  const h = setup();
  act(() => {
    h.result.current.keyboard.handleKeyPress("A4");
    h.result.current.keyboard.handleKeyPress("B4");
    h.result.current.keyboard.handleKeyRelease("B4");
    h.result.current.keyboard.handleKeyRelease("A4");
  });
  expect(h.state.setActiveKeys).toHaveBeenLastCalledWith(null);
  h.advance(h.tailMs);
  expect(h.gain.at(h.context.currentTime)).toBe(0);
});
