import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSynthStore } from '@/store/synthStore';
import { usePresetsDropdown } from '../usePresetsDropdown';
import { presets } from '@/data/presets';
import { createMockStore } from '@/test/testHelpers';
import { ToastProvider } from '@/components/Toast/ToastProvider';
import type { ReactNode } from 'react';
let state = createMockStore();
const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;
beforeEach(() => {
  state = createMockStore({ presetId: presets[presets.length - 1].id });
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
