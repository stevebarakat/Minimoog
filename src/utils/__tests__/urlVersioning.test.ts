import { afterEach, expect, it } from 'vitest';
import { decodeURLSettings, loadStateFromURL, saveStateToURL } from '../urlUtils';
import { DEFAULT_SYNTH_STATE } from '@/config/constants';
const open = (q: string) => window.history.replaceState({}, '', `/?${q}`);
afterEach(() => window.history.replaceState({}, '', '/'));
it.each(['v=2&delay_enabled=true&delay_time=50', 'v=&main_volume=10', 'v=NaN', 'v=1&v=0'])('ignores unsupported version %s', q => {
  open(q);
  expect(decodeURLSettings().status).toBe('unsupported');
  expect(loadStateFromURL()).toBeNull();
});
it.each(['', 'NaN', 'Infinity', '-Infinity', '50', '2junk'])('defaults invalid grouped delay token %j', value => {
  open('delay_enabled=true&delay_time=' + encodeURIComponent(value) + '&delay_feedback=0');
  expect(() => loadStateFromURL()).not.toThrow();
  expect(loadStateFromURL()?.delay).toEqual({ enabled: true, time: 4, mix: 0, feedback: 0 });
});
it('validates enums/booleans and retains valid siblings', () => {
  open('osc3_waveform=bad&osc3_range=bad&osc3_enabled=bad&osc3_freq=+9&osc3_volume=0');
  expect(loadStateFromURL()?.oscillator3).toEqual({ waveform: 'triangle', range: '8', frequency: 9, enabled: false, volume: 0 });
  expect(loadStateFromURL()).not.toHaveProperty('osc3Control');
});
it('version one reads independent fields without resetting missing siblings', () => {
  const base = { ...DEFAULT_SYNTH_STATE, oscillator1: { ...DEFAULT_SYNTH_STATE.oscillator1, volume: 2.5, frequency: -9 } };
  const r = decodeURLSettings('?v=1&osc1_waveform=triangle&mod_wheel=0', base);
  expect(r.state?.oscillator1).toEqual({ ...base.oscillator1, waveform: 'triangle' });
  expect(r.state?.modWheel).toBe(0);
  expect(r.state).not.toHaveProperty('oscillator2');
});
it.each(['0', '-.25', '+2.5', '1e-3'])('preserves complete finite token %s', value => {
  open('master_tune=' + encodeURIComponent(value));
  expect(loadStateFromURL()?.masterTune).toBe(Number(value));
});
it('safe writer emits v1 and cannot format damaged/null persistent state', () => {
  for (const input of [null, NaN, {}, [], { oscillator1: null, delay: { time: NaN } }, { ...DEFAULT_SYNTH_STATE, mixer: null }]) {
    expect(() => saveStateToURL(input)).not.toThrow();
    const query = saveStateToURL(input);
    expect(new URLSearchParams(query).get('v')).toBe('1');
    open(query);
    expect(() => loadStateFromURL()).not.toThrow();
    expect(loadStateFromURL()?.mixer?.external.enabled).toBe(false);
  }
});
it('valid zero/false and external consent survive serialization', () => {
  const q = saveStateToURL({ ...DEFAULT_SYNTH_STATE, mainVolume: 0, effectsEnabled: false, mixer: { ...DEFAULT_SYNTH_STATE.mixer, external: { enabled: true, volume: 0 } } });
  open(q);
  expect(loadStateFromURL()?.mainVolume).toBe(0);
  expect(loadStateFromURL()?.effectsEnabled).toBe(false);
  expect(loadStateFromURL()?.mixer?.external).toEqual({ enabled: false, volume: 0 });
  expect(q).not.toContain('mix_ext_enabled');
});
// Independently specified transport boundaries, including compatibility fallback values.
const numericCases: [string, string, number, number, number][] = [
  ...[1, 2, 3].flatMap(n => [[`osc${n}_freq`, `oscillator${n}.frequency`, -12, 12, 0], [`osc${n}_volume`, `oscillator${n}.volume`, 0, 10, 5]] as [string, string, number, number, number][]),
  ['master_tune', 'masterTune', -12, 12, 0], ['pitch_wheel', 'pitchWheel', 0, 100, 50], ['mod_wheel', 'modWheel', 0, 100, 50], ['filter_cutoff', 'filterCutoff', -5, 5, 3.9],
  ...[['filter_emphasis', 'filterEmphasis', 0], ['filter_contour', 'filterContourAmount', 4.71], ['filter_attack', 'filterAttack', .3], ['filter_decay', 'filterDecay', 0], ['filter_sustain', 'filterSustain', 4.5], ['loudness_attack', 'loudnessAttack', .5], ['loudness_decay', 'loudnessDecay', 0], ['loudness_sustain', 'loudnessSustain', 5], ['lfo_rate', 'lfoRate', 5], ['mod_mix', 'modMix', 0], ['glide_time', 'glideTime', .1], ['main_volume', 'mainVolume', 2.5], ['effects_volume', 'effectsVolume', 7], ['aux_volume', 'auxOutput.volume', 0], ['mix_noise_vol', 'mixer.noise.volume', 0], ['mix_ext_vol', 'mixer.external.volume', 0], ['delay_time', 'delay.time', 4], ['delay_mix', 'delay.mix', 0], ['delay_feedback', 'delay.feedback', 0], ['reverb_mix', 'reverb.mix', 0], ['reverb_tone', 'reverb.tone', 5]].map(([key, path, fallback]) => [key, path, 0, 10, fallback] as [string, string, number, number, number]),
];
const leaf = (object: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], object);
it.each(numericCases)('URL boundary %s', (key, path, min, max, fallback) => {
  for (const x of [min, max, (min + max) / 2])
    expect(leaf(decodeURLSettings('?v=1&' + key + '=' + encodeURIComponent(x)).state, path)).toBe(x);
  for (const x of [String(min - .000001), String(max + .000001), 'NaN', 'Infinity', '1e999', 'abc', '1junk'])
    expect(leaf(decodeURLSettings('?v=1&' + key + '=' + encodeURIComponent(x)).state, path)).toBe(fallback);
});
it('URL enums cover all supported values independently', () => {
  const cases: [string, string, string[], string][] = [...([1, 2, 3].flatMap(n => [[`osc${n}_waveform`, `oscillator${n}.waveform`, ['triangle', 'tri_saw', 'sawtooth', 'rev_saw', 'pulse1', 'pulse2', 'pulse3'], n === 3 ? 'triangle' : 'sawtooth'], [`osc${n}_range`, `oscillator${n}.range`, ['32', '16', '8', '4', '2', 'lo'], '8']]) as [string, string, string[], string][]), ['filter_type', 'filterType', ['huovilainen'], 'huovilainen'], ['mix_noise_type', 'mixer.noise.noiseType', ['white', 'pink'], 'white'], ['lfo_waveform', 'lfoWaveform', ['triangle', 'square'], 'triangle']];
  for (const [key, path, values, fallback] of cases) {
    for (const x of values)
      expect(leaf(decodeURLSettings('?v=1&' + key + '=' + x).state, path)).toBe(x);
    expect(leaf(decodeURLSettings('?v=1&' + key + '=bad').state, path)).toBe(fallback);
  }
});
it('URL booleans preserve false and reject coercion', () => {
  const fields = [['osc1_enabled', 'oscillator1.enabled'], ['osc2_enabled', 'oscillator2.enabled'], ['osc3_enabled', 'oscillator3.enabled'], ['main_active', 'isMainActive'], ['glide_on', 'glideOn'], ['filter_mod_on', 'filterModulationOn'], ['keyboard_control1', 'keyboardControl1'], ['keyboard_control2', 'keyboardControl2'], ['osc_mod_on', 'oscillatorModulationOn'], ['osc3_control', 'osc3Control'], ['osc3_filter_eg', 'osc3FilterEgSwitch'], ['noise_lfo_switch', 'noiseLfoSwitch'], ['tuner_on', 'tunerOn'], ['decay_switch', 'decaySwitchOn'], ['mix_noise_enabled', 'mixer.noise.enabled'], ['aux_enabled', 'auxOutput.enabled'], ['effects_enabled', 'effectsEnabled'], ['delay_enabled', 'delay.enabled'], ['reverb_enabled', 'reverb.enabled']];
  for (const [key, path] of fields) {
    for (const x of ['true', 'false'])
      expect(leaf(decodeURLSettings('?v=1&' + key + '=' + x).state, path)).toBe(x === 'true');
    for (const x of ['0', '1', 'bad', 'FALSE'])
      expect(leaf(decodeURLSettings('?v=1&' + key + '=' + x).state, path)).toBe(key === 'effects_enabled');
  }
});

it('validates the current patch while preserving valid siblings in partial v1 objects', () => {
  const base = { ...DEFAULT_SYNTH_STATE, activeKeys: 'runtime', oscillator1: { ...DEFAULT_SYNTH_STATE.oscillator1, frequency: NaN, volume: 2.25, enabled: false }, delay: { enabled: false, time: null, mix: 0, feedback: 7 } };
  const result = decodeURLSettings('?v=1&osc1_waveform=triangle&delay_feedback=bad', base).state;
  expect(result?.oscillator1).toEqual({ waveform: 'triangle', range: '8', frequency: 0, volume: 2.25, enabled: false });
  expect(result?.delay).toEqual({ enabled: false, time: 2.5, mix: 0, feedback: 0 });
  expect(result).not.toHaveProperty('activeKeys');
  expect(base.oscillator1.volume).toBe(2.25);
});
it('intentionally defaults invalid present effects_enabled to true, preserving valid false', () => {
  expect(decodeURLSettings('?effects_enabled=bad').state?.effectsEnabled).toBe(true);
  expect(decodeURLSettings('?v=0&effects_enabled=false').state?.effectsEnabled).toBe(false);
  expect(decodeURLSettings('?v=1&effects_enabled=bad').state?.effectsEnabled).toBe(true);
});
