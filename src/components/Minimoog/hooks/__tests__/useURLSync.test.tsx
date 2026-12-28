import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SYNTH_STATE } from '@/config/constants';
import { useURLSync } from '../useURLSync';
const rig = vi.hoisted(() => ({ load: vi.fn(), base: {} as Record<string, unknown> }));
vi.mock('@/store/synthStore', () => ({ useSynthStore: { getState: () => ({ ...rig.base, loadPreset: rig.load }) } }));
beforeEach(() => {
  vi.useFakeTimers();
  rig.load.mockReset();
  rig.base = DEFAULT_SYNTH_STATE;
  vi.mocked(localStorage.setItem).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState({}, '', '/');
});
it('leaves unknown versions and saved patches untouched', () => {
  window.history.replaceState({}, '', '/?v=99&main_volume=10');
  const h = renderHook(() => useURLSync());
  expect(h.result.current.status).toBe('unsupported');
  expect(rig.load).not.toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  h.unmount();
});
it('keeps shared links beyond the historical clearing deadline', () => {
  const query = '?v=1&main_volume=0';
  window.history.replaceState({}, '', query);
  const h = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledWith({ mainVolume: 0 });
  act(() => vi.advanceTimersByTime(11000));
  expect(window.location.search).toBe(query);
  expect(vi.getTimerCount()).toBe(0);
  h.unmount();
});
it('does not treat tracking-only parameters as a patch', () => {
  window.history.replaceState({}, '', '/?utm_source=test');
  const h = renderHook(() => useURLSync());
  expect(h.result.current.status).toBe('none');
  expect(rig.load).not.toHaveBeenCalled();
  h.unmount();
});
