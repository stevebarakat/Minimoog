import { afterEach, describe, expect, it } from "vitest";
import { loadStateFromURL, saveStateToURL } from "../urlUtils";
import { presets } from "@/data/presets";
import { convertPresetToStoreFormat } from "../presetConversionUtils";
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


describe("oscillator URL volume validation", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));
  for (const key of ["oscillator1", "oscillator2", "oscillator3"] as const) {
    const prefix = `osc${key.slice(-1)}`;
    it.each(["bad", "NaN", "Infinity", "-Infinity", "", "   ", "-1", "10.01", "7junk", "1e999", "0x7", "0x10"])(`${key} defaults invalid %j to 5`, value => {
      const params = new URLSearchParams({ [`${prefix}_waveform`]: "triangle", [`${prefix}_volume`]: value });
      openLink(params.toString());
      expect(loadStateFromURL()?.[key]?.volume).toBe(5);
      expect(loadStateFromURL()?.[key]?.waveform).toBe("triangle");
    });
    it.each(["0", "10", "5.5", ".5", "1e0", "1e-7", " 2.5 "])(`${key} preserves valid %j`, value => {
      openLink(new URLSearchParams({ [`${prefix}_waveform`]: "triangle", [`${prefix}_volume`]: value }).toString());
      expect(loadStateFromURL()?.[key]?.volume).toBe(Number(value));
    });
    it(`${key} defaults missing volume and leaves an absent oscillator untouched`, () => {
      openLink(`${prefix}_waveform=triangle`);
      expect(loadStateFromURL()?.[key]?.volume).toBe(5);
      openLink("utm_source=test");
      expect(loadStateFromURL()?.[key]).toBeUndefined();
    });
  }
  it.each(presets.map(p => [p.id, p] as const))("preserves oscillator settings in shared preset %s", (_id, preset) => {
    const state = { ...DEFAULT_SYNTH_STATE, ...convertPresetToStoreFormat(preset) };
    openLink(saveStateToURL(state));
    const loaded = loadStateFromURL();
    for (const key of ["oscillator1", "oscillator2", "oscillator3"] as const) expect(loaded?.[key]).toEqual(state[key]);
  });
});

// PR #38's finite brands exposed these bare-parseFloat startup paths.
describe("legacy mixer URL NaN fallback", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));
  it.each(["mix_noise_vol", "mix_ext_vol"])("does not throw for malformed %s during startup decoding", field => {
    const params = new URLSearchParams({ mix_noise_enabled: "true", mix_noise_type: "white", mix_ext_vol: "0", mix_noise_vol: "0" });
    params.set(field, "abc");openLink(params.toString());
    expect(() => loadStateFromURL()).not.toThrow();
    expect(loadStateFromURL()?.mixer).toEqual({noise:{enabled:true,noiseType:"white",volume:0},external:{enabled:false,volume:0}});
  });
  it.each([["0",0],["2.5",2.5],["10",10],["2junk",0]])("preserves valid mixer values and rejects malformed token %s", (raw, expected) => {
    openLink(new URLSearchParams({mix_noise_enabled:"false",mix_noise_type:"pink",mix_noise_vol:String(raw),mix_ext_vol:String(raw)}).toString());
    const mixer=loadStateFromURL()?.mixer;expect(mixer?.noise.volume).toBe(expected);expect(mixer?.external.volume).toBe(expected);expect(mixer?.noise.enabled).toBe(false);expect(mixer?.external.enabled).toBe(false);
  });
  it("preserves missing-volume defaults and the existing mixer group gate",()=>{
    openLink("mix_noise_enabled=true");expect(loadStateFromURL()?.mixer?.noise.volume).toBe(0);expect(loadStateFromURL()?.mixer?.external.volume).toBe(0);
    openLink("mix_noise_vol=abc&mix_ext_vol=abc");expect(loadStateFromURL()).toEqual({});
  });
});
