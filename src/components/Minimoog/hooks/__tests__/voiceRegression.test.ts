import { useRef, useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { initializeNodePool, disposeNodePool } from "@/utils/nodePoolingUtils";
import { calculateGlideTime, mapEnvelopeTime } from "@/utils";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useKeyboardHandlers } from "@/components/Keyboard/hooks/useKeyboardHandlers";
import { useEnvelopes } from "../useEnvelopes";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

function setup(overrides: Parameters<typeof createMockStore>[0] = {}) {
  const state = createMockStore({ decaySwitchOn: true, ...overrides });
  vi.mocked(useSynthStore).mockImplementation((selector?: (store: ReturnType<typeof createMockStore>) => unknown) =>
    selector ? selector(state) : state
  );
  const audio = recordingAudioContext();
  const mixer = audio.context.createGain();
  const vca = audio.context.createGain();
  vca.gain.value = 0;
  mixer.connect(vca);
  vca.connect(audio.context.destination);
  const filter = { triggerAttack: vi.fn(), triggerRelease: vi.fn() };
  const { result } = renderHook(() => {
    const factory = (oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3") => ({
      oscillatorKey, detuneCents: 0, volumeBoost: 1,
      createOscillator: (config: Parameters<typeof createBaseOscillator>[0], output?: AudioNode) =>
        createBaseOscillator(config, () => { throw new Error("Custom wave not used by this fixture"); }, output),
    });
    const osc1 = useOscillatorFactory(audio.context, mixer, factory("oscillator1"));
    const osc2 = useOscillatorFactory(audio.context, mixer, factory("oscillator2"));
    const osc3 = useOscillatorFactory(audio.context, mixer, factory("oscillator3"));
    const synth = useEnvelopes({ audioContext: audio.context, loudnessEnvelopeGain: vca,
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
  });
  const advance = (ms: number) => act(() => audio.advance(ms));
  const attack = (note = "A4") => act(() => result.current.synth.triggerAttack(note));
  const release = () => act(() => result.current.synth.triggerRelease());
  const press = (note: string) => act(() => result.current.keyboard.handleKeyPress(note));
  const lift = (note: string) => act(() => result.current.keyboard.handleKeyRelease(note));
  const gain = audio.param(vca.gain);
  // Topological audibility proxy only: a running oscillator routed to an open
  // VCA. No waveform, filter, effects, noise or external input is rendered.
  const sounding = () => [...audio.running].filter((osc) =>
    [...(audio.edges.get(osc) ?? [])].some((gainNode) =>
      audio.edges.get(gainNode)?.has(mixer)) && gain.value > 0
  ).length;
  const settle = () => advance(Math.ceil((mapEnvelopeTime(state.loudnessAttack) + mapEnvelopeTime(state.loudnessDecay)) * 1000));
  const tailMs = Math.ceil((0.002 + mapEnvelopeTime(state.loudnessDecay)) * 1000);
  return { ...audio, state, mixer, vca, gain, filter, result, advance, attack, release, press, lift, sounding, settle, tailMs };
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

describe("voice regression contracts before persistent oscillators", () => {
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
      { method: "cancel", time: 0 }, { method: "set", value: 0, time: 0 },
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
      { method: "cancel", time: now }, { method: "set", value: 0.8, time: now },
      { method: "linear", value: 0, time: now + 0.002 + mapEnvelopeTime(h.state.loudnessDecay) },
    ]);
    h.advance(h.tailMs);
    expect(h.gain.value).toBe(0);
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
    // Oscillator 1's current 8-foot range maps A4 (440 Hz) to 220 Hz.
    expect(original[0].frequency.value, "glide handover returns to held A4").toBe(220);
    expect(h.oscillators).toEqual(original);
    expect(h.graphEvents.filter((event) => event.kind === "stop")).toEqual([]);
    h.lift("A4"); h.advance(h.tailMs);
    expect(h.sounding()).toBe(0);
  });

  it("hands back to a held key after a non-glide retrigger", () => {
    const h = setup();
    h.press("A4"); h.advance(5);
    h.press("B4"); h.advance(5);
    h.lift("B4"); h.advance(10);
    expect(h.result.current.pressed.current).toEqual(["A4"]);
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(3);
    expect(h.param(h.oscillators[h.oscillators.length - 3].frequency).calls.slice(-1)[0]).toMatchObject({ value: 220 });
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
      { method: "cancel", time: now }, { method: "set", value: 220, time: now },
      { method: "linear", value: 440 * 2 ** (2 / 12) * 0.5, time: now + calculateGlideTime(h.state.glideTime) },
    ]);
  });

  it.fails.each([false, true])("keeps sources alive until the VCA reaches zero (decay switch %s)", (decaySwitchOn) => {
    const h = setup({ decaySwitchOn });
    h.attack(); h.settle(); h.release();
    expect(h.gain.value).toBe(0.8);
    expect(h.gain.calls.slice(-1)[0]).toMatchObject({ method: "linear", value: 0 });
    // Known bug: useEnvelopes stops all three sources immediately.
    expect(h.running.size, "release tail sources must remain running").toBe(3);
    h.advance(Math.ceil((h.gain.calls.slice(-1)[0].time - h.context.currentTime) * 1000));
    expect(h.sounding()).toBe(0);
  });

  it.fails("a release timer cannot stop a newly retriggered note", () => {
    const h = setup();
    h.attack(); h.settle(); h.release();
    h.advance(1); h.attack("B4");
    expect(h.sounding()).toBe(3);
    h.advance(h.tailMs);
    expect(h.gain.value).toBeGreaterThan(0);
    // Known bug: the old loudness release timeout targets the factory's new note.
    expect(h.sounding(), "new note survives the previous release deadline").toBe(3);
  });

  it.each([false, true])("hold A, tap B, release both within 15 ms stays silent (glide %s)", (glideOn) => {
    const h = setup({ glideOn });
    h.press("A4"); h.advance(5); h.settle();
    h.press("B4"); h.advance(1); h.lift("B4");
    h.advance(1); h.lift("A4");
    expect(h.result.current.pressed.current).toEqual([]);
    // Includes the existing 5ms attack, 15ms minimum gate and full release.
    h.advance(5 + 15 + h.tailMs);
    expect(h.gain.value).toBe(0);
    expect(h.sounding()).toBe(0);
    const attacks = h.filter.triggerAttack.mock.calls.length;
    h.advance(h.tailMs);
    expect(h.filter.triggerAttack).toHaveBeenCalledTimes(attacks);
    expect(h.sounding()).toBe(0);
  });

  it.fails("keeps oscillator creation flat over 100 notes", () => {
    const h = setup();
    h.attack(); h.settle(); h.release(); h.advance(h.tailMs);
    const initialCount = h.oscillators.length;
    for (let i = 1; i < 100; i++) {
      h.attack(i % 2 ? "B4" : "A4"); h.release(); h.advance(h.tailMs);
    }
    // Known bug: three single-use oscillators are allocated for every note.
    expect(h.oscillators.length, "oscillator allocation after 100 notes").toBe(initialCount);
  });

  it.fails.each(["creation", "connections"])("keeps gain %s flat over 100 notes", (contract) => {
    const h = setup();
    h.attack(); h.release(); h.advance(h.tailMs);
    const initialCount = h.gains.length;
    for (let i = 1; i < 100; i++) {
      h.attack(); h.release(); h.advance(h.tailMs);
    }
    // Known bug: factory.stop() never calls baseOscillator.cleanup(), leaving
    // each per-note gain active in the real pool and connected to the mixer.
    if (contract === "creation") {
      expect(h.gains.length, "gain allocation after 100 notes").toBe(initialCount);
    } else {
      expect(h.gains.filter((node) => h.edges.get(node)?.has(h.mixer)), "retained mixer input gains after 100 notes").toHaveLength(3);
    }
  });
});
