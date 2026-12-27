import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordingAudioContext } from "@/test/recordingAudioContext";
import { createMockStore } from "@/test/testHelpers";
import { useSynthStore } from "@/store/synthStore";
import type { SynthState } from "@/store/types/synth";
import {
  createFilterEnvelopeRange,
  createModMixRange, createModWheelRange, createPitchWheelRange,
} from "@/store/types/synth";
import { useAudio } from "../useAudio";
import { useAudioNodes } from "../useAudioNodes";

// The real store, signal, filter modulation, manager and voices are exercised
// together: they share one stateful modulation signal.
vi.unmock("@/store/synthStore");
vi.mock("../useAudioNodes", () => ({ useAudioNodes: vi.fn() }));
vi.mock("../useNoiseAndAux", () => ({ useNoiseAndAux: vi.fn() }));
vi.mock("@/components/Keyboard/hooks", () => ({ useMidiHandling: vi.fn() }));
vi.mock("@/hooks/useMediaQuery", () => ({ useIsMobile: () => false }));
beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

function setup(patch: Partial<SynthState>) {
  useSynthStore.setState({ ...createMockStore({
    osc3Control: true, activeKeys: null, pitchWheel: createPitchWheelRange(50), modMix: createModMixRange(0), ...patch,
  }) });
  const audio = recordingAudioContext(), filterMessages: unknown[] = [];
  const nodes = {
    mixerNode: audio.context.createGain(), loudnessEnvelopeGain: audio.context.createGain(),
    filterNode: { port: { postMessage: (message: unknown) => filterMessages.push(message), addEventListener: vi.fn(), removeEventListener: vi.fn() } },
  };
  vi.mocked(useAudioNodes).mockReturnValue(nodes as unknown as ReturnType<typeof useAudioNodes>);
  const { unmount } = renderHook(() => useAudio(audio.context));
  const lanes = audio.controlSources.map((source, index) => ({
    raw: audio.param(source.offset),
    depth: audio.param(([...audio.edges.get(source)!][0] as GainNode).gain),
    cents: (at = audio.context.currentTime) => audio.computed(audio.oscillators[index].detune, at),
  }));
  const writes = () => lanes.map(({ raw }) => raw.calls.length);
  return { ...audio, lanes, writes, filterMessages, unmount,
    advance: (ms: number) => act(() => audio.advance(ms)),
    patch: (next: Partial<SynthState>) => act(() => useSynthStore.setState(next)),
  };
}

const sawSource = { osc3FilterEgSwitch: false, oscillator3: { ...createMockStore().oscillator3, waveform: "sawtooth", range: "8" } } as const;
const sawAt = (time: number) => 2 * ((10 * time) % 1) - 1;

it.each([
  ["modulation switched off", { oscillatorModulationOn: false, modWheel: createModWheelRange(20) }],
  ["wheel at zero", { oscillatorModulationOn: true, modWheel: createModWheelRange(0) }],
] as const)("leaves the shared pink-noise stream to the filter: %s", (_, inactive) => {
  const base = createMockStore();
  const random = vi.spyOn(Math, "random").mockReturnValue(.75);
  const h = setup({ ...inactive, filterModulationOn: true, noiseLfoSwitch: false, modMix: createModMixRange(10),
    mixer: { ...base.mixer, noise: { ...base.mixer.noise, noiseType: "pink" } } });
  h.advance(64);
  const draws = random.mock.calls.length, messages = h.filterMessages.length;
  h.advance(1600);
  expect(h.filterMessages.length - messages, "filter modulation keeps running").toBe(100);
  expect(random.mock.calls.length - draws, "idle oscillator lanes must not consume filter noise").toBe(100);
});

it("starts the filter-envelope modulation contour when the wheel is raised into a held note", () => {
  // Filter modulation would keep advancing the shared envelope by itself.
  const h = setup({ oscillatorModulationOn: true, modWheel: createModWheelRange(0), filterModulationOn: false, osc3FilterEgSwitch: true, decaySwitchOn: true,
    filterAttack: createFilterEnvelopeRange(1), filterDecay: createFilterEnvelopeRange(5), filterSustain: createFilterEnvelopeRange(2) });
  h.advance(100); h.patch({ activeKeys: "A4" }); h.advance(1500);
  h.patch({ modWheel: createModWheelRange(100) });
  h.advance(3);
  // 0.75s decay from the peak to 20% sustain, observed five 16ms callbacks apart.
  for (let elapsed = 0; elapsed < .6; elapsed += .08) {
    const level = .2 + .8 * Math.exp(-5 * elapsed / .75);
    for (const lane of h.lanes) expect(lane.cents(), "the held envelope starts when modulation does").toBeCloseTo(150 * (2 * level - 1), 6);
    h.advance(80);
  }
});

it.each([
  ["switch", { oscillatorModulationOn: false }, { oscillatorModulationOn: true }],
  ["wheel", { modWheel: createModWheelRange(0) }, { modWheel: createModWheelRange(100) }],
] as const)("fades to exact zero without a value step and re-enables from a fresh sample (%s)", (_, off, on) => {
  const h = setup({ oscillatorModulationOn: true, modWheel: createModWheelRange(100), ...sawSource });
  // The callback at 48ms falls inside the fade: it must not step the held value.
  h.advance(46);
  const held = h.lanes.map(lane => lane.cents()), writes = h.writes(), start = h.context.currentTime;
  for (const value of held) expect(value).toBeCloseTo(150 * sawAt(.032), 8);
  h.patch(off);
  for (const ms of [0, 1, 2, 3]) {
    h.lanes.forEach((lane, index) => expect(lane.cents(), "fade is one continuous ramp").toBeCloseTo(held[index] * (1 - ms / 3), 8));
    h.advance(1);
  }
  h.lanes.forEach(lane => expect(lane.depth.at(start + .003)).toBe(0));
  h.advance(80);
  expect(h.writes(), "a silent lane takes no samples").toEqual(writes);

  h.patch(on);
  const now = h.context.currentTime, fresh = 150 * sawAt(now);
  for (const lane of h.lanes) {
    expect(lane.cents(), "re-enable starts from silence").toBeCloseTo(0, 10);
    for (const ms of [1, 2, 3]) expect(lane.cents(now + ms / 1000), "fade-in must use the current signal").toBeCloseTo(fresh * ms / 3, 8);
  }
  expect(h.writes()).toEqual(writes.map(count => count + 1));
  // The interval was never restarted: its next callback stays on the 16ms grid.
  h.advance(15);
  expect(h.writes()).toEqual(writes.map(count => count + 2));
  for (const lane of h.lanes) expect(lane.raw.calls.slice(-1)[0].time).toBeCloseTo(.144, 10);
});

it("reverses an unfinished fade continuously and never resamples or rephases for nonzero edits", () => {
  const h = setup({ oscillatorModulationOn: true, modWheel: createModWheelRange(100), ...sawSource });
  h.advance(34);
  const held = h.lanes.map(lane => lane.cents()), writes = h.writes(), timers = vi.getTimerCount();
  h.patch({ oscillatorModulationOn: false }); h.advance(1); h.patch({ oscillatorModulationOn: true });
  h.lanes.forEach((lane, index) => expect(lane.cents(), "reversal starts at the sounding depth").toBeCloseTo(held[index] * 2 / 3, 8));
  h.advance(3);
  h.lanes.forEach((lane, index) => expect(lane.cents()).toBeCloseTo(held[index], 8));
  for (const wheel of [80, 60, 90, 100]) { h.patch({ modWheel: createModWheelRange(wheel) }); h.advance(2); }
  expect(h.writes(), "depth edits take no samples").toEqual(writes);
  h.advance(2);
  expect(h.writes(), "the 48ms callback keeps its phase").toEqual(writes.map(count => count + 1));
  expect(vi.getTimerCount()).toBe(timers);
  h.unmount(); expect(vi.getTimerCount()).toBe(0);
});

it("samples the newly selected source when one edit both changes and enables modulation", () => {
  const h = setup({ oscillatorModulationOn: false, modWheel: createModWheelRange(100), ...sawSource,
    oscillator3: { ...sawSource.oscillator3, waveform: "triangle" } });
  h.advance(30);
  h.patch({ oscillatorModulationOn: true, ...sawSource });
  const now = h.context.currentTime;
  for (const lane of h.lanes) expect(lane.cents(now + .003), "stale modulation source").toBeCloseTo(150 * sawAt(now), 8);
});
