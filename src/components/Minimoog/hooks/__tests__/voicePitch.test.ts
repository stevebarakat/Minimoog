import { useEffect } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMasterTuneRange, createModWheelRange, createPitchWheelRange } from "@/store/types/synth";
import { createMockStore } from "@/test/testHelpers";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createBaseOscillator } from "@/components/OscillatorBank/audio/baseOscillator";
import { useOscillatorFactory } from "@/components/OscillatorBank/hooks/useOscillatorFactory";
import { useModulationManager } from "../useModulationManager";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

function setup(pitchWheel = 50, modulation = false, detuneCents = 0, oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3" = "oscillator1") {
  const state = createMockStore({
    glideOn: false,
    pitchWheel: createPitchWheelRange(pitchWheel),
    oscillatorModulationOn: modulation,
    modWheel: createModWheelRange(100),
  });
  vi.mocked(useSynthStore).mockImplementation((selector?: (store: typeof state) => unknown) =>
    selector ? selector(state) : state);
  const audio = recordingAudioContext();
  const mixer = audio.context.createGain();
  const { result, rerender, unmount } = renderHook(() => {
    const manager = useModulationManager(audio.context);
    const { setModSignalFunction } = manager;
    useEffect(() => setModSignalFunction(() => 1), [setModSignalFunction]);
    return useOscillatorFactory(audio.context, mixer, {
      oscillatorKey, detuneCents, volumeBoost: 1,
      oscillatorModulation: manager,
      createOscillator: (config, output) => createBaseOscillator(config, () => {
        throw new Error("Pitch fixture uses the standard sawtooth");
      }, output),
    });
  });
  const node = audio.oscillators[0];
  const graph = [...audio.graphEvents];
  let attacks = 0;
  const advance = (ms: number) => act(() => audio.advance(ms));
  return {
    ...audio, node, advance,
    attack(note: string) {
      act(() => result.current.triggerAttack(note));
      // Exact production first/subsequent non-glide ramp durations.
      advance(attacks++ === 0 ? 5 : 3);
    },
    patch(update: Parameters<typeof createMockStore>[0]) {
      Object.assign(state, update);
      rerender();
    },
    // Preserve exact effective-pitch assertions independently of publication lag.
    effectivePitch: () => audio.effectivePitch(node),
    unchangedGraph() {
      expect(audio.graphEvents).toEqual(graph);
      expect(audio.oscillators).toEqual([node]);
      expect(audio.running.has(node)).toBe(true);
      unmount();
      expect(audio.running.size).toBe(0);
      expect(audio.runningControls.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    },
  };
}

const a4 = 440; // Concert-pitch 8-foot reference.
const b4 = 440 * 2 ** (2 / 12);
const bendRatio = (wheel: number) => 2 ** (((wheel - 50) / 50) * 200 / 1200);
const modulationRatio = 2 ** (150 / 1200); // 100% wheel, constant unit signal.

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("effective persistent voice pitch (frequency × detune)", () => {
  it.each(["switch", "wheel"])("clears nonzero modulation via %s and keeps subsequent notes in tune", (control) => {
    const h = setup(50, true);
    h.attack("A4"); h.advance(16);
    expect(h.effectivePitch()).toBeCloseTo(a4 * modulationRatio, 12);
    h.patch(control === "switch" ? { oscillatorModulationOn: false } : { modWheel: createModWheelRange(0) });
    expect(h.effectivePitch()).toBeCloseTo(a4 * modulationRatio, 12);
    h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4, 12);
    h.advance(32);
    expect(h.effectivePitch()).toBeCloseTo(a4, 12);
    h.attack("B4");
    expect(h.effectivePitch()).toBeCloseTo(b4, 12);
    h.advance(32);
    expect(h.effectivePitch()).toBeCloseTo(b4, 12);
    h.unchangedGraph();
  });

  it.each([0, 25, 75, 100])("bends successive non-glide notes exactly once with wheel %s, then centers", (wheel) => {
    const h = setup();
    h.attack("A4");
    h.patch({ pitchWheel: createPitchWheelRange(wheel) });
    h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel), 12);
    h.attack("B4");
    expect(h.effectivePitch()).toBeCloseTo(b4 * bendRatio(wheel), 12);
    h.attack("A4");
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel), 12);
    h.patch({ pitchWheel: createPitchWheelRange(50) }); h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4, 12);
    h.attack("B4");
    expect(h.effectivePitch()).toBeCloseTo(b4, 12);
    h.unchangedGraph();
  });

  it.each([0, 25, 75, 100])("centers a pitch wheel already off-center on the first attack (%s)", (wheel) => {
    const h = setup(wheel);
    h.attack("A4");
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel), 12);
    h.patch({ pitchWheel: createPitchWheelRange(50) }); h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4, 12);
    h.attack("B4");
    expect(h.effectivePitch()).toBeCloseTo(b4, 12);
    h.unchangedGraph();
  });

  it.each([
    [25, "switch"], [75, "switch"], [25, "wheel"], [75, "wheel"],
  ] as const)("disabling modulation preserves bend %s via %s, including later notes", (wheel, control) => {
    const h = setup(wheel, true);
    h.attack("A4"); h.advance(16);
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel) * modulationRatio, 12);
    h.patch(control === "switch" ? { oscillatorModulationOn: false } : { modWheel: createModWheelRange(0) });
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel) * modulationRatio, 12);
    h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel), 12);
    h.advance(32);
    h.attack("B4");
    expect(h.effectivePitch()).toBeCloseTo(b4 * bendRatio(wheel), 12);
    h.patch({ pitchWheel: createPitchWheelRange(50) }); h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(b4, 12);
    h.unchangedGraph();
  });
});


it.each([25, 75])("moves bend %s while modulation is running, then disables it without losing bend", (wheel) => {
  const h = setup(50, true);
  h.attack("A4"); h.advance(16);
  expect(h.effectivePitch()).toBeCloseTo(a4 * modulationRatio, 12);
  h.patch({ pitchWheel: createPitchWheelRange(wheel) }); h.advance(3);
  expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel) * modulationRatio, 12);
  h.advance(32);
  expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel) * modulationRatio, 12);
  h.patch({ oscillatorModulationOn: false }); h.advance(3);
  expect(h.effectivePitch()).toBeCloseTo(a4 * bendRatio(wheel), 12);
  h.attack("B4");
  expect(h.effectivePitch()).toBeCloseTo(b4 * bendRatio(wheel), 12);
  h.unchangedGraph();
});


describe("effective persistent voice pitch fine offsets", () => {
  it.each([2, -1])("retains the %s-cent voice offset through bend/modulation changes and later notes", cents => {
    const h = setup(75, true, cents), fine = 2 ** (cents / 1200);
    h.attack("A4"); h.advance(16);
    expect(h.effectivePitch()).toBeCloseTo(a4 * fine * bendRatio(75) * modulationRatio, 12);
    h.patch({ oscillatorModulationOn: false }); h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4 * fine * bendRatio(75), 12);
    h.patch({ pitchWheel: createPitchWheelRange(50) }); h.advance(3);
    expect(h.effectivePitch()).toBeCloseTo(a4 * fine, 12);
    h.attack("B4"); expect(h.effectivePitch()).toBeCloseTo(b4 * fine, 12);
    h.unchangedGraph();
  });
});

// Approved policy: tune the unbent base, clamp it, then apply independent
// bend/modulation. The voice owner also reserves post-footage Nyquist headroom.
describe("approved independent base clamp at the voice", () => {
  it.each([0, 50, 100])("bends C0 independently of its 20 Hz base floor with the wheel at %s", wheel => {
    const h = setup(50); h.attack("C0");
    h.patch({ pitchWheel: createPitchWheelRange(wheel) }); h.advance(3);
    expect(h.effectivePitch(), "bend applies after the base floor").toBeCloseTo(20 * bendRatio(wheel), 10); // 20 Hz at the 8-foot mapping.
  });
  it.each([0, 50, 100])("bends G9 independently of its 22,050 Hz base ceiling with the wheel at %s", wheel => {
    const h = setup(wheel); h.patch({ masterTune: createMasterTuneRange(12) }); h.attack("G9");
    expect(h.effectivePitch(), "bend applies after the base ceiling").toBeCloseTo(Math.min(22050, h.context.sampleRate / 2 / 2 ** (351 / 1200)) * bendRatio(wheel), 8);
  });
});


it.each((["oscillator1", "oscillator2", "oscillator3"] as const).flatMap(key =>
  (["32", "16", "8", "4", "2"] as const).map(range => ({ key, range }))))(
  "$key applies $range footage while held and retains tuning, bend and modulation after glide",
  ({ key, range }) => {
    const h = setup(75, true, 0, key);
    const oscillator = { ...createMockStore()[key], frequency: 1, range, enabled: true };
    h.patch({ [key]: oscillator, masterTune: createMasterTuneRange(1), osc3Control: true });
    h.attack("A4"); h.advance(32);
    const factor = { "32": .25, "16": .5, "8": 1, "4": 2, "2": 4 }[range];
    const tuning = 2 ** (2 / 12) * bendRatio(75) * modulationRatio;
    expect(h.effectivePitch()).toBeCloseTo(440 * factor * tuning, 9);
    h.patch({ glideOn: true }); h.attack("A5"); h.advance(50);
    h.patch({ [key]: { ...oscillator, range: "8" } }); h.advance(5);
    h.advance(3000);
    expect(h.effectivePitch()).toBeCloseTo(880 * tuning, 9);
    h.unchangedGraph();
  }
);
