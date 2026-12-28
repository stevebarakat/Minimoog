import { afterEach, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { loadStateFromURL, saveStateToURL } from "../urlUtils";
const file = 'src/utils/__tests__/fixtures/url-v0.json';
const queries = ['glide_on=false', 'filter_cutoff=0', 'main_volume=0', 'master_tune=0', 'osc1_waveform=triangle&osc1_range=8', 'mix_noise_enabled=false', 'loudness_attack=0', 'lfo_waveform=triangle', 'keyboard_control1=false', 'osc3_control=false', 'noise_lfo_switch=false', 'aux_enabled=false', 'effects_volume=0', 'delay_enabled=false', 'reverb_enabled=false', 'tuner_on=false', 'effects_enabled=false', 'glide_time=2&mix_noise_vol=3', 'utm_source=test'];
if (process.env.FREEZE_URL_V0 === '1') {
  const rows = queries.map(query => {
    window.history.replaceState({}, '', `/?${query}`);
    return { query, state: loadStateFromURL() };
  });
  writeFileSync(file, JSON.stringify(rows, null, 2) + '\n');
}
afterEach(() => window.history.replaceState({}, '', '/'));
it('preserves frozen version-zero group gates and missing defaults', () => {
  for (const row of JSON.parse(readFileSync(file, 'utf8'))) {
    window.history.replaceState({}, '', `/?${row.query}`);
    expect(loadStateFromURL()).toEqual(row.state);
  }
});
it('reads all frozen production factory links without changing legitimate fields', () => {
  const frozen = JSON.parse(readFileSync('src/utils/__tests__/fixtures/settings-baseline.json', 'utf8'));
  expect(frozen.factory).toHaveLength(35);
  for (const row of frozen.factory) {
    window.history.replaceState({}, '', `/?${row.url}`);
    const legacy = loadStateFromURL();
    expect(legacy).toEqual({ ...frozen.canonical, ...row.state });
    window.history.replaceState({}, '', `/?${saveStateToURL({ ...frozen.canonical, ...row.state })}`);
    expect(loadStateFromURL()).toEqual(legacy);
  }
});

it('explicit v=0 preserves every frozen unversioned group/default fixture', () => {
  for (const row of JSON.parse(readFileSync(file, 'utf8'))) {
    window.history.replaceState({}, '', `/?v=0&${row.query}`);
    expect(loadStateFromURL()).toEqual(row.state);
  }
});
