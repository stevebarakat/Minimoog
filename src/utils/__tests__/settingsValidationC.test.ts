import { createExternalInputVolumeRange } from '@/types/branded';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SYNTH_STATE, DEFAULT_USER_SETTINGS } from '@/config/constants';
import { presets } from '@/data/presets';
import { convertPresetToStoreFormat, convertStateToPresetFormat } from '../presetConversionUtils';
import { validateSettingsPatch } from '../settingsContract';
import { matchingPresetId } from '../presetIdentity';
import { createSynthActions } from '@/store/actions/synthActions';
import { createInitialState } from '@/store/initialState';
import { createMockStore } from '@/test/testHelpers';
import type { SynthState, SynthActions } from '@/store/types/synth';
import * as dataAPI from '@/utils/data';
import * as utilsAPI from '@/utils';
import { readFileSync } from 'node:fs';
const storage = await vi.importActual<typeof import('../typedStorage')>('../typedStorage');
let records: Map<string, string>;
beforeEach(() => {
  records = new Map();
  vi.mocked(localStorage.getItem).mockImplementation(key => records.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockReset().mockImplementation((key, value) => { records.set(key, value); });
  vi.mocked(localStorage.removeItem).mockReset().mockImplementation(key => { records.delete(key); });
  vi.mocked(dataAPI.saveSynthSettings).mockImplementation(storage.saveSynthSettings);
  vi.mocked(dataAPI.savePresetIdentity).mockImplementation(storage.savePresetIdentity);
  vi.mocked(utilsAPI.loadSynthSettings).mockImplementation(storage.loadSynthSettings);
  vi.mocked(utilsAPI.loadPresetIdentity).mockImplementation(storage.loadPresetIdentity);
  vi.mocked(utilsAPI.savePresetIdentity).mockImplementation(storage.savePresetIdentity);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.mocked(utilsAPI.loadSynthSettings).mockReturnValue(null); });
function rig(initial?: SynthState) {
  let state: SynthState & SynthActions = { ...createMockStore(), ...structuredClone(DEFAULT_SYNTH_STATE), ...initial, presetId: initial?.presetId ?? null };
  const actions = createSynthActions(((update: Partial<SynthState> | ((state: SynthState) => Partial<SynthState>)) => {
    state = { ...state, ...(typeof update === 'function' ? update(state) : update) };
  }) as Parameters<typeof createSynthActions>[0]);
  state = { ...state, ...actions };
  return { get: () => state, actions };
}
it('partial preset conversion preserves current siblings and validates present values', () => {
  const base = { ...DEFAULT_SYNTH_STATE, oscillator1: { ...DEFAULT_SYNTH_STATE.oscillator1, frequency: -9, enabled: false, volume: 2.25 } };
  const patch = convertPresetToStoreFormat({ controllers: { tune: 'bad' }, oscillators: { oscillator1: { volume: 0 }, activeKeys: 'C4', setMainVolume: 'bad' }, filter: { filterCutoff: 0 } }, base);
  expect(patch).toEqual({ masterTune: 0, oscillator1: { ...base.oscillator1, volume: 0 }, filterCutoff: 0 });
  expect(base.oscillator1.volume).toBe(2.25);
});
it.each([null, [], true, 7, 'source code'])('does not execute or throw on malformed preset root %j', input => {
  expect(() => convertPresetToStoreFormat(input)).not.toThrow();
  expect(convertPresetToStoreFormat(input)).toEqual({});
});
it('loadPreset deep-completes partial objects and rejects runtime/action injection', () => {
  const r = rig();
  const context = r.get().audioContext, delay = r.get().delay;
  r.actions.loadPreset({ oscillator1: { volume: 0, frequency: NaN }, delay: { feedback: 0 }, options: { welcomeTour: 'bad' }, audioContext: null, activeKeys: 'A4', presetId: 'forged', loadPreset: 'overwritten', unknown: true });
  expect(r.get().oscillator1).toEqual({ ...DEFAULT_SYNTH_STATE.oscillator1, volume: 0, frequency: 0 });
  expect(r.get().delay).toEqual({ ...delay, feedback: 0 });
  expect(r.get().audioContext).toBe(context);
  expect(typeof r.get().loadPreset).toBe('function');
  expect(r.get().activeKeys).toBeNull();
  expect(r.get()).not.toHaveProperty('unknown');
  expect(r.get().presetId).toBeNull();
  expect(JSON.parse(records.get('minimoog:synth-settings')!)).not.toHaveProperty('presetId');
});
it('preset selection, true edits, URL application and reload reconcile one identity', () => {
  const r = rig(), p = presets[0];
  r.actions.loadPreset(convertPresetToStoreFormat(p, r.get()), p.id);
  expect(r.get().presetId).toBe(p.id);
  expect(records.get('lastLoadedPresetId')).toBe(p.id);
  r.actions.setMainVolume(r.get().mainVolume);
  expect(r.get().presetId).toBe(p.id); // no-op is not an edit
  const originalVolume = r.get().mainVolume;
  r.actions.setMainVolume(originalVolume === 0 ? 1 : 0);
  expect(r.get().presetId).toBe(p.id);
  expect(records.get('lastLoadedPresetId')).toBe(p.id);
  expect(matchingPresetId(p.id, r.get())).toBeNull();
  const reloaded = createInitialState();
  expect(reloaded.presetId).toBe(p.id); expect(matchingPresetId(p.id, reloaded)).toBeNull();
  r.actions.setMainVolume(originalVolume);
  expect(matchingPresetId(p.id, r.get())).toBe(p.id);
  expect(matchingPresetId(p.id, createInitialState())).toBe(p.id);
  r.actions.loadPreset(convertPresetToStoreFormat(p), p.id);
  expect(createInitialState().presetId).toBe(p.id);
  r.actions.loadPreset({ mainVolume: r.get().mainVolume }); // even an equal URL has no asserted preset identity
  expect(r.get().presetId).toBeNull();
});
it('repair invalidates stale preset identity, including when removal is denied', () => {
  const p = presets[0], settings = { ...DEFAULT_SYNTH_STATE, ...convertPresetToStoreFormat(p), unknown: 'strip' };
  records.set('minimoog:synth-settings', JSON.stringify(settings)); records.set('lastLoadedPresetId', p.id);
  vi.mocked(localStorage.removeItem).mockImplementation(() => { throw Error('denied'); });
  expect(createInitialState().presetId).toBeNull();
  expect(JSON.parse(records.get('minimoog:synth-settings')!)).not.toHaveProperty('unknown');
});
it('contains identity write failures without pretending preset application failed', () => {
  const r = rig(), p = presets[0];
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { if (key === 'lastLoadedPresetId') throw Error('denied'); records.set(key, value); });
  expect(() => r.actions.loadPreset(convertPresetToStoreFormat(p), p.id)).not.toThrow();
  expect(r.get().presetId).toBe(p.id);
  expect(r.get().filterCutoff).toBe(p.filter.filterCutoff);
});
it('validates damaged exports while preserving valid siblings and every factory export', () => {
  const value = convertStateToPresetFormat({ oscillator1: null, mixer: null, mainVolume: 0, effectsEnabled: false, filterCutoff: NaN, delay: { enabled: false, mix: 0, time: null, feedback: .5 } }, 'id', 'name', 'description', 'Custom');
  expect(value.mainVolume).toBe(0); expect(value.effects?.enabled).toBe(false);
  expect(value.filter.filterCutoff).toBe(3.9);
  expect(value.effects?.delay).toEqual({ enabled: false, mix: 0, time: 2.5, feedback: .5 });
  expect(value.oscillators.mixer?.external.enabled).toBe(false);
  expect(() => convertStateToPresetFormat(null, 'id', 'n', 'd', 'Custom')).not.toThrow();
  const frozen = JSON.parse(readFileSync('src/utils/__tests__/fixtures/settings-baseline.json', 'utf8'));
  const exports = JSON.parse(readFileSync('src/utils/__tests__/fixtures/preset-exports.json', 'utf8'));
  expect(frozen.factory).toHaveLength(35);
  for (const row of frozen.factory) {
    const state = { ...frozen.canonical, ...row.state };
    const exported = convertStateToPresetFormat(state, row.id, 'name', 'description', 'category');
    expect(exported).toEqual(exports.factory.find((p: {id:string}) => p.id === row.id));
    expect({ ...state, ...convertPresetToStoreFormat(exported) }).toEqual(state);
  }
  expect(convertStateToPresetFormat({...frozen.canonical,...frozen.developmentStarter},'starter-preset','name','description','category')).toEqual(exports.developmentStarter);
});
it('patch invalid-value fallback is canonical while missing fields retain valid siblings', () => {
  const base = { ...DEFAULT_SYNTH_STATE, delay: { enabled: false, time: 7.25, mix: 0, feedback: 6 } };
  expect(validateSettingsPatch({ delay: { feedback: 'bad' } }, base).patch.delay).toEqual({ enabled: false, time: 7.25, mix: 0, feedback: 3 });
});
it.each(['welcomeTour', 'tooltips', 'magnifyKnobs', 'onboardingVisible'] as const)('validates preference %s as a boolean and preserves false', key => {
  for (const invalid of [null, 'false', 0, 1, [], {}]) {
    records.set('minimoog:options', JSON.stringify({ ...DEFAULT_USER_SETTINGS, [key]: invalid }));
    expect(storage.loadUserSettings()[key]).toBe(DEFAULT_USER_SETTINGS[key]);
  }
  records.set('minimoog:options', JSON.stringify({ ...DEFAULT_USER_SETTINGS, [key]: false }));
  expect(storage.loadUserSettings()[key]).toBe(false);
});
it('repairs preference records once and preserves unrelated settings', () => {
  records.set('minimoog:options', '{"welcomeTour":false,"tooltips":"false","magnifyKnobs":true,"extra":1}');
  records.set('minimoog:synth-settings', 'untouched');
  expect(storage.loadUserSettings()).toEqual({ welcomeTour: false, tooltips: false, magnifyKnobs: true, onboardingVisible: false });
  expect(storage.loadUserSettings()).toEqual(JSON.parse(records.get('minimoog:options')!));
  expect(localStorage.setItem).toHaveBeenCalledTimes(1);
  expect(records.get('minimoog:synth-settings')).toBe('untouched');
});
it('sanitizes saved preference patches before state application', () => {
  const r = rig(); r.actions.setOptions({ welcomeTour: false, tooltips: 'bad', magnifyKnobs: true, runtime: 1 });
  expect(r.get().options).toEqual({ welcomeTour: false, tooltips: false, magnifyKnobs: true, onboardingVisible: false });
});
it('retains known panel identifiers, valid positions and fractional/negative coordinates', () => {
  records.set('minimoog:effects-open', '["delay","unknown","reverb","delay",null]');
  records.set('minimoog:effects-positions', '{"delay":{"x":-12.25,"y":0,"extra":2},"reverb":{"x":17,"y":29.5},"unknown":{"x":0,"y":0}}');
  expect([...storage.loadOpenEffects()]).toEqual(['delay', 'reverb']);
  expect(storage.loadPanelPositions()).toEqual({ delay: { x: -12.25, y: 0 }, reverb: { x: 17, y: 29.5 } });
  storage.loadOpenEffects(); storage.loadPanelPositions(); expect(localStorage.setItem).toHaveBeenCalledTimes(2);
});
it.each([null, [], { x: '1', y: 2 }, { x: null, y: 2 }, { x: 1 }, { x: Infinity, y: 0 }, { x: NaN, y: 0 }])('rejects malformed coordinate pair %j preserving valid other panels', bad => {
  storage.savePanelPositions({ delay: bad, reverb: { x: 2.25, y: -5 } });
  expect(storage.loadPanelPositions()).toEqual({ reverb: { x: 2.25, y: -5 } });
});
it('contains malformed JSON, denied storage and unknown effect saves', () => {
  for (const key of ['minimoog:options', 'minimoog:effects-open', 'minimoog:effects-positions']) records.set(key, '{invalid');
  expect(storage.loadUserSettings()).toEqual(DEFAULT_USER_SETTINGS); expect(storage.loadOpenEffects().size).toBe(0); expect(storage.loadPanelPositions()).toEqual({});
  storage.saveOpenEffects(new Set(['delay', 'bad'])); expect([...storage.loadOpenEffects()]).toEqual(['delay']);
  vi.mocked(localStorage.getItem).mockImplementation(() => { throw Error('denied'); });
  vi.mocked(localStorage.setItem).mockImplementation(() => { throw Error('denied'); });
  expect(storage.loadUserSettings()).toEqual(DEFAULT_USER_SETTINGS); expect(storage.loadPanelPositions()).toEqual({});
  expect(() => storage.saveUserSettings({ tooltips: false })).not.toThrow(); expect(() => storage.saveOpenEffects(new Set(['delay']))).not.toThrow();
});
it.each(['minimoog:synth-settings', 'lastLoadedPresetId'])('reports partial reset and attempts both removals when %s is denied', denied => {
  for (const key of ['minimoog:synth-settings', 'lastLoadedPresetId', 'minimoog:options', 'minimoog:effects-positions']) records.set(key, 'keep');
  vi.mocked(localStorage.removeItem).mockImplementation(key => { if (key === denied) throw Error('denied'); records.delete(key); });
  expect(storage.resetSynthSettingsResult()).toEqual({ settingsCleared: denied !== 'minimoog:synth-settings', identityCleared: denied !== 'lastLoadedPresetId' });
  expect(records.get('minimoog:options')).toBe('keep'); expect(records.get('minimoog:effects-positions')).toBe('keep'); expect(localStorage.removeItem).toHaveBeenCalledTimes(2);
});

it('performance edits preserve identity across reload even when metadata removal is denied', () => {
  const r = rig(), p = presets[0];
  r.actions.loadPreset(convertPresetToStoreFormat(p), p.id);
  expect(r.get().presetId).toBe(p.id);
  vi.mocked(localStorage.removeItem).mockImplementation(() => { throw Error('metadata removal denied'); });
  r.actions.setPitchWheel(0);
  expect(records.get('lastLoadedPresetId')).toBe(p.id);
  expect(createInitialState().presetId).toBe(p.id);
  expect(createInitialState().pitchWheel).toBe(0);
});

it('preserves valid legacy persistent fields and precedence in the broad oscillators container', () => {
  expect(convertPresetToStoreFormat({ controllers: { tune: 1 }, mainVolume: 2, oscillators: { masterTune: -9, mainVolume: 0, isMainActive: false, audioContext: { context: 'bad' }, presetId: 'bad' } })).toEqual({ masterTune: -9, mainVolume: 0, isMainActive: false });
});

// One independently timed row per origin retains all 35 × 35 transitions without
// giving the entire matrix a single five-second budget under concurrent CI load.
it.each(presets)('all 35 transitions and a fresh selection preserve partial-patch identity from $id', p => {
  expect(presets).toHaveLength(35);
  records.clear();
  const fresh = rig(createInitialState()); fresh.actions.loadPreset(convertPresetToStoreFormat(p, fresh.get()), p.id);
  expect(fresh.get().presetId, p.id).toBe(p.id);
  expect(matchingPresetId(p.id, fresh.get()), p.id).toBe(p.id);
  fresh.actions.loadPreset(convertPresetToStoreFormat(p, fresh.get()), p.id);
  expect(fresh.get().presetId).toBe(p.id);
  for (const next of presets) {
    const r = rig(); r.actions.loadPreset(convertPresetToStoreFormat(p,r.get()),p.id);
    r.actions.setReverb({mix:9,tone:1});
    r.actions.setTunerOn(true); r.actions.setAuxOutput({enabled:true,volume:8});
    r.actions.loadPreset(convertPresetToStoreFormat(next,r.get()),next.id);
    expect(r.get().presetId, p.id+' → '+next.id).toBe(next.id);
    expect(matchingPresetId(next.id, r.get()), p.id+' → '+next.id).toBe(next.id);
  }
});
it('performance utilities and unchanged writes preserve matching; sound edits retain origin and can revert', () => {
 const r=rig(),p=presets[0];r.actions.loadPreset(convertPresetToStoreFormat(p,r.get()),p.id);
 for(const value of [0,100,50])r.actions.setPitchWheel(value);
 r.actions.setTunerOn(true);r.actions.setAuxOutput({enabled:true,volume:8});r.actions.setIsMainActive(false);r.actions.setMixerExternal({enabled:true,volume:createExternalInputVolumeRange(8)});
 expect(r.get().presetId).toBe(p.id);
 expect(createInitialState().presetId).toBe(p.id);
 const originalWheel=r.get().modWheel!;
 r.actions.setModWheel(originalWheel);expect(matchingPresetId(p.id,r.get())).toBe(p.id);
 r.actions.setModWheel(originalWheel===0?1:0);expect(r.get().presetId).toBe(p.id);expect(matchingPresetId(p.id,r.get())).toBeNull();
 expect(createInitialState().presetId).toBe(p.id);
 r.actions.setModWheel(originalWheel);expect(matchingPresetId(p.id,r.get())).toBe(p.id);
});
it('historical missing delay defaults and external admission are observable assertions',()=>{
 const p={...presets[0],effects:{delay:{enabled:true}}};
 expect(convertPresetToStoreFormat(p,{...DEFAULT_SYNTH_STATE,delay:{enabled:false,time:9,mix:9,feedback:9}}).delay).toEqual({enabled:true,time:2.5,mix:5,feedback:3});
 const r=rig();r.actions.loadPreset({mixer:{external:{enabled:true,volume:0}}});expect(r.get().mixer.external).toEqual({enabled:false,volume:0});
});

it.each(['pitch bend and release','tuner enabled','main output disabled','sound edit'])('fresh startup → %s → reload persists the correct identity', kind => {
 records.clear(); const initial=createInitialState(); expect(initial.presetId).toBeTruthy();
 expect(records.has('lastLoadedPresetId')).toBe(false);
 const r=rig(initial);
 if(kind==='pitch bend and release'){r.actions.setPitchWheel(100);r.actions.setPitchWheel(50);}
 if(kind==='tuner enabled')r.actions.setTunerOn(true);
 if(kind==='main output disabled')r.actions.setIsMainActive(false);
 if(kind==='sound edit')r.actions.setMainVolume(r.get().mainVolume===0?1:0);
 const expected=initial.presetId;
 expect(r.get().presetId).toBe(expected);
 expect(records.get('lastLoadedPresetId')??null).toBe(expected);
 const reloaded=createInitialState();expect(reloaded.presetId).toBe(expected);
 expect(matchingPresetId(expected,reloaded)).toBe(kind==='sound edit'?null:expected);
});

it.each(['', 'unknown', '__proto__', 'constructor', 'null', '123', ' classic-minimoog-lead ', '{"id":"classic-minimoog-lead"}'])('rejects invalid saved origin %j without changing the patch', id => {
 const r=rig(),p=presets[0];r.actions.loadPreset(convertPresetToStoreFormat(p,r.get()),p.id);
 records.set('lastLoadedPresetId',id);const saved=JSON.parse(records.get('minimoog:synth-settings')!);
 const state=createInitialState();expect(state.presetId).toBeNull();expect(state.mainVolume).toBe(saved.mainVolume);
 expect(records.has('lastLoadedPresetId')).toBe(false);
});
it('does not infer a previously cleared origin even when a saved patch matches a factory',()=>{
 const r=rig(),p=presets[0];r.actions.loadPreset(convertPresetToStoreFormat(p,r.get()),p.id);
 records.delete('lastLoadedPresetId');const state=createInitialState();
 expect(matchingPresetId(p.id,state)).toBe(p.id);expect(state.presetId).toBeNull();
});
it('keeps the visible Aux Output switch classified as sound and separate auxOutput fields excluded',()=>{
 const r=rig(),p=presets[0];r.actions.loadPreset(convertPresetToStoreFormat(p,r.get()),p.id);
 const original=r.get().effectsEnabled!;r.actions.setEffectsEnabled(!original);
 expect(r.get().presetId).toBe(p.id);expect(matchingPresetId(p.id,r.get())).toBeNull();
 r.actions.setEffectsEnabled(original);r.actions.setAuxOutput({enabled:true,volume:3.25});
 expect(matchingPresetId(p.id,r.get())).toBe(p.id);
});
