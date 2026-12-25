import { afterEach, describe, expect, it } from "vitest";
import { loadStateFromURL, saveStateToURL } from "../urlUtils";
import { DEFAULT_SYNTH_STATE } from "@/config";
import { createExternalInputVolumeRange } from "@/store/types/synth";

const stateWithExternalInputOn = {
  ...DEFAULT_SYNTH_STATE,
  mixer: {
    ...DEFAULT_SYNTH_STATE.mixer,
    external: { enabled: true, volume: createExternalInputVolumeRange(7) },
  },
};

function openLink(query: string) {
  window.history.replaceState({}, "", `/?${query}`);
}

describe("shared links and External Input", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("does not write the External Input switch into new links", () => {
    const params = new URLSearchParams(saveStateToURL(stateWithExternalInputOn));

    expect(params.has("mix_ext_enabled")).toBe(false);
    expect(params.get("mix_ext_vol")).toBe("7");
  });

  it("never switches External Input on from a link", () => {
    openLink(
      "mix_noise_enabled=true&mix_noise_vol=3&mix_noise_type=pink&mix_ext_enabled=true&mix_ext_vol=7"
    );

    expect(loadStateFromURL()?.mixer?.external.enabled).toBe(false);
  });

  it("still loads the other mixer settings from an old link that switches it on", () => {
    openLink(
      "mix_noise_enabled=true&mix_noise_vol=3&mix_noise_type=pink&mix_ext_enabled=true&mix_ext_vol=7"
    );

    expect(loadStateFromURL()?.mixer).toEqual({
      noise: { enabled: true, volume: 3, noiseType: "pink" },
      external: { enabled: false, volume: 7 },
    });
  });
});


describe("shared links and master effects output", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));

  it("round-trips master bypass separately from individual effect switches", () => {
    const state = { ...DEFAULT_SYNTH_STATE, effectsEnabled: false,
      delay: { ...DEFAULT_SYNTH_STATE.delay, enabled: true },
      reverb: { ...DEFAULT_SYNTH_STATE.reverb, enabled: false } };
    openLink(saveStateToURL(state));
    const loaded = loadStateFromURL();
    expect(loaded?.effectsEnabled).toBe(false);
    expect(loaded?.delay?.enabled).toBe(true);
    expect(loaded?.reverb?.enabled).toBe(false);
  });

  it("keeps effects output enabled for an old link without the new master flag", () => {
    openLink("delay_enabled=true&reverb_enabled=false");
    expect(loadStateFromURL()?.effectsEnabled).toBe(true);
  });

  it("ignores query strings that hold no synth settings", () => {
    openLink("utm_source=codrops&fbclid=abc");
    expect(loadStateFromURL()).toEqual({});
  });

  it("restores master bypass from a link that also has tracking parameters", () => {
    openLink("effects_enabled=false&utm_source=codrops");
    expect(loadStateFromURL()).toEqual({ effectsEnabled: false });
  });
});

describe("oscillator URL volume decoding", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));
  it.each([0, 5, 10])("preserves finite oscillator volume %s independently of the audio fixture", (volume) => {
    openLink(`osc1_waveform=sawtooth&osc1_freq=0&osc1_range=8&osc1_enabled=true&osc1_volume=${volume}`);
    const decoded = loadStateFromURL();
    expect(decoded?.oscillator1?.volume).toBe(volume);
    expect(decoded?.oscillator1?.enabled).toBe(true);
  });
});
