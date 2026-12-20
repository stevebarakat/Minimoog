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
