import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSynthStore } from '@/store/synthStore';
import { usePresetsDropdown } from '../usePresetsDropdown';
import { presets } from '@/data/presets';
import { createVolumeRange } from '@/types/branded';
import { DEFAULT_SYNTH_STATE } from '@/config/constants';
import { convertPresetToStoreFormat } from '@/utils/presetConversionUtils';
import { createMockStore } from '@/test/testHelpers';
import { ToastProvider } from '@/components/Toast/ToastProvider';
import type { ReactNode } from 'react';
let state = createMockStore();
const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;
beforeEach(() => {
  const p=presets[presets.length-1];
  state = createMockStore({...DEFAULT_SYNTH_STATE,...convertPresetToStoreFormat(p,DEFAULT_SYNTH_STATE),presetId:p.id});
  vi.mocked(localStorage.getItem).mockReturnValue(state.presetId!);
  vi.mocked(useSynthStore).mockImplementation(selector => selector ? selector(state) : state);
  Object.assign(useSynthStore, { getState: () => state });
});
afterEach(() => { vi.mocked(localStorage.getItem).mockReset(); });
it('sorts a copy of factory data and follows the single store identity after edits', () => {
  const before = presets.map(p => p.id);
  const h = renderHook(() => usePresetsDropdown(), { wrapper });
  expect(h.result.current.filteredPresets[0].id).toBe(state.presetId);
  expect(presets.map(p => p.id)).toEqual(before);
  state = { ...state, presetId: null }; h.rerender();
  expect(h.result.current.currentPreset).toBeNull();
  h.unmount();
});
it('a display metadata storage failure does not turn an applied preset into a false error', () => {
  vi.mocked(localStorage.setItem).mockImplementation(() => { throw Error('denied'); });
  const h = renderHook(() => usePresetsDropdown(), { wrapper });
  h.result.current.handlePresetSelect(presets[0]);
  expect(state.loadPreset).toHaveBeenCalledWith(expect.any(Object), presets[0].id);
  expect(h.result.current.error).toBeNull();
  h.unmount();
  vi.mocked(localStorage.setItem).mockReset();
});

it('derives Active, Modified and reverted Active for all 35 origins without losing their names',()=>{
 expect(presets).toHaveLength(35);const h=renderHook(()=>usePresetsDropdown(),{wrapper});
 for(const p of presets){
  state=createMockStore({...DEFAULT_SYNTH_STATE,...convertPresetToStoreFormat(p,DEFAULT_SYNTH_STATE),presetId:p.id});h.rerender();
  expect(h.result.current.currentPreset).toBe(p.name);expect(h.result.current.isModified,p.id).toBe(false);
  const original=state.mainVolume;state={...state,mainVolume:createVolumeRange(original===0?1:0)};h.rerender();
  expect(h.result.current.currentPreset).toBe(p.name);expect(h.result.current.isModified,p.id).toBe(true);expect(h.result.current.filteredPresets[0].id).toBe(p.id);
  state={...state,mainVolume:original};h.rerender();expect(h.result.current.isModified,p.id).toBe(false);
 }
});
it('pins only within the selected category and leaves imported ordering untouched',()=>{
 const before=presets.map(p=>p.id);const origin=presets[presets.length-1];
 const h=renderHook(()=>usePresetsDropdown(),{wrapper});
 act(()=>h.result.current.setSelectedCategory(origin.category));
 expect(h.result.current.filteredPresets[0].id).toBe(origin.id);
 expect(h.result.current.filteredPresets.every(p=>p.category===origin.category)).toBe(true);
 const other=presets.find(p=>p.category!==origin.category)!;
 act(()=>h.result.current.setSelectedCategory(other.category));
 expect(h.result.current.filteredPresets.map(p=>p.id)).toEqual(presets.filter(p=>p.category===other.category).map(p=>p.id));
 expect(presets.map(p=>p.id)).toEqual(before);
});
