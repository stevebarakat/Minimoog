import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "../initialState";
import { DEFAULT_SYNTH_STATE } from "@/config";
import { loadSynthSettings } from "@/utils";
import { createExternalInputVolumeRange } from "@/store/types/synth";

const savedWithExternalInputOn = {
  ...DEFAULT_SYNTH_STATE,
  mixer: {
    ...DEFAULT_SYNTH_STATE.mixer,
    external: { enabled: true, volume: createExternalInputVolumeRange(7) },
  },
};

describe("createInitialState", () => {
  it("starts with External Input off even when saved settings had it on", () => {
    vi.mocked(loadSynthSettings).mockReturnValueOnce(savedWithExternalInputOn);

    expect(createInitialState().mixer.external.enabled).toBe(false);
  });

  it("keeps the saved External Input volume", () => {
    vi.mocked(loadSynthSettings).mockReturnValueOnce(savedWithExternalInputOn);

    expect(createInitialState().mixer.external.volume).toBe(7);
  });

  it("keeps the rest of the saved mixer settings", () => {
    vi.mocked(loadSynthSettings).mockReturnValueOnce(savedWithExternalInputOn);

    expect(createInitialState().mixer.noise).toEqual(
      DEFAULT_SYNTH_STATE.mixer.noise
    );
  });
});


describe("saved master effects output", () => {
  it("restores saved bypass without changing individual effects", () => {
    vi.mocked(loadSynthSettings).mockReturnValueOnce({ ...DEFAULT_SYNTH_STATE, effectsEnabled: false });
    const loaded = createInitialState();
    expect(loaded.effectsEnabled).toBe(false);
    expect(loaded.delay).toEqual(DEFAULT_SYNTH_STATE.delay);
    expect(loaded.reverb).toEqual(DEFAULT_SYNTH_STATE.reverb);
  });

  it("enables master output when older saved settings have no master flag", () => {
    const { effectsEnabled: previous, ...legacy } = DEFAULT_SYNTH_STATE;
    expect(previous).toBe(true);
    vi.mocked(loadSynthSettings).mockReturnValueOnce(legacy);
    expect(createInitialState().effectsEnabled).toBe(true);
  });
});
