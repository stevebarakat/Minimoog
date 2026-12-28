import { expect, it } from "vitest";
import { SETTINGS_FIELDS, validatePersistedSettings } from "../settingsContract";
import { readFileSync } from "node:fs";
// Independent specification: do not generate expected domains from production descriptors.
const numbers: [string, number, number][] = [
  ...['oscillator1.frequency', 'oscillator2.frequency', 'oscillator3.frequency', 'masterTune'].map(p => [p, -12, 12] as [string, number, number]),
  ['filterCutoff', -5, 5], ['pitchWheel', 0, 100], ['modWheel', 0, 100],
  ...['oscillator1.volume', 'oscillator2.volume', 'oscillator3.volume', 'mainVolume', 'glideTime', 'filterEmphasis', 'filterContourAmount', 'filterAttack', 'filterDecay', 'filterSustain', 'loudnessAttack', 'loudnessDecay', 'loudnessSustain', 'lfoRate', 'modMix', 'mixer.noise.volume', 'mixer.external.volume', 'auxOutput.volume', 'effectsVolume', 'delay.time', 'delay.mix', 'delay.feedback', 'reverb.mix', 'reverb.tone'].map(p => [p, 0, 10] as [string, number, number]),
];
const enums: [string, string[]][] = [...['oscillator1', 'oscillator2', 'oscillator3'].flatMap(p => [[p + '.waveform', ['triangle', 'tri_saw', 'sawtooth', 'rev_saw', 'pulse1', 'pulse2', 'pulse3']], [p + '.range', ['32', '16', '8', '4', '2', 'lo']]] as [string, string[]][]), ['filterType', ['huovilainen']], ['lfoWaveform', ['triangle', 'square']], ['mixer.noise.noiseType', ['white', 'pink']]];
const booleans = ['oscillator1.enabled', 'oscillator2.enabled', 'oscillator3.enabled', 'isMainActive', 'glideOn', 'filterModulationOn', 'keyboardControl1', 'keyboardControl2', 'oscillatorModulationOn', 'osc3Control', 'osc3FilterEgSwitch', 'noiseLfoSwitch', 'tunerOn', 'decaySwitchOn', 'mixer.noise.enabled', 'mixer.external.enabled', 'auxOutput.enabled', 'effectsEnabled', 'delay.enabled', 'reverb.enabled'];
it('independent matrix covers every contract leaf', () => expect([...numbers.map(r => r[0]), ...enums.map(r => r[0]), ...booleans].sort()).toEqual(Object.keys(SETTINGS_FIELDS).sort()));
it.each(numbers)('%s accepts exact endpoints and rejects just outside', (path, min, max) => {
  for (const value of [min, max, (min + max) / 2])
    expect(SETTINGS_FIELDS[path](value)).toBe(true);
  for (const value of [min - .000001, max + .000001, NaN, Infinity, -Infinity, null, '0', false])
    expect(SETTINGS_FIELDS[path](value)).toBe(false);
});
it.each(enums)('%s supports each specified enum value', (path, values) => {
  for (const value of values)
    expect(SETTINGS_FIELDS[path](value)).toBe(true);
  for (const value of ['', null, 0, 'UNKNOWN'])
    expect(SETTINGS_FIELDS[path](value)).toBe(false);
});
it.each(booleans)('%s accepts only actual booleans', path => {
  expect(SETTINGS_FIELDS[path](true)).toBe(true);
  expect(SETTINGS_FIELDS[path](false)).toBe(true);
  for (const x of ['true', 'false', 0, 1, null])
    expect(SETTINGS_FIELDS[path](x)).toBe(false);
});
it('flags consent and unknown-field repairs for persistence', () => {
  const canonical = JSON.parse(readFileSync('src/utils/__tests__/fixtures/settings-baseline.json', 'utf8')).canonical;
  const input = { ...canonical, unknown: 1, mixer: { ...canonical.mixer, external: { enabled: true, volume: 0 } } };
  const r = validatePersistedSettings(input);
  expect(r.repaired).toBe(true);
  expect(r.settings.mixer.external).toEqual({ enabled: false, volume: 0 });
  expect(r.settings).not.toHaveProperty('unknown');
  expect(validatePersistedSettings(r.settings).repaired).toBe(false);
});
