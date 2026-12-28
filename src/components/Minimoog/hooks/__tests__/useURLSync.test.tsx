import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SYNTH_STATE } from '@/config/constants';
import { useURLSync } from '../useURLSync';
const rig = vi.hoisted(() => ({ load: vi.fn(), base: {} as Record<string, unknown> }));
vi.mock('@/store/synthStore', () => ({ useSynthStore: { getState: () => ({ ...rig.base, loadPreset: rig.load }) } }));
let saved: string | null;
beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState({ unrelated: { router: 'keep' } }, '', '/');
  saved = JSON.stringify(DEFAULT_SYNTH_STATE);
  rig.base = structuredClone(DEFAULT_SYNTH_STATE);
  rig.load.mockReset().mockImplementation(patch => {
    rig.base = { ...rig.base, ...patch };
    saved = JSON.stringify(rig.base);
  });
  vi.mocked(localStorage.getItem).mockImplementation(() => saved);
  vi.mocked(localStorage.setItem).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, '', '/');
});
const open = (query = '?v=1&main_volume=0') => window.history.replaceState({ unrelated: { router: 'keep' } }, '', '/' + query);
const edit = () => { rig.base = { ...rig.base, mainVolume: 3.25 }; saved = JSON.stringify(rig.base); };
it('leaves unknown versions and saved patches untouched and unmarked', () => {
  open('?v=99&main_volume=10');
  const before = history.state;
  const h = renderHook(() => useURLSync());
  expect(h.result.current.status).toBe('unsupported');
  expect(rig.load).not.toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(history.state).toEqual(before);
  h.unmount();
});
it('keeps shared links beyond the historical clearing deadline', () => {
  const query = '?v=1&main_volume=0';
  open(query);
  const h = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledWith({ mainVolume: 0 });
  act(() => vi.advanceTimersByTime(11000));
  expect(window.location.search).toBe(query);
  expect(vi.getTimerCount()).toBe(0);
  h.unmount();
});
it('does not treat tracking-only parameters as a patch or mark them', () => {
  open('?utm_source=test');
  const before = history.state;
  const h = renderHook(() => useURLSync());
  expect(h.result.current.status).toBe('none');
  expect(rig.load).not.toHaveBeenCalled();
  expect(history.state).toEqual(before);
  h.unmount();
});
it.each(['reload', 'app-update reload', 'React remount'])('open → edit → %s preserves current settings', () => {
  open();
  const first = renderHook(() => useURLSync());
  expect(rig.base.mainVolume).toBe(0);
  expect(history.state.unrelated).toEqual({ router: 'keep' });
  first.unmount();
  edit();
  // A new document/store initializes from the existing persisted patch, with the same entry state.
  rig.base = JSON.parse(saved!);
  const next = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledTimes(1);
  expect(rig.base.mainVolume).toBe(3.25);
  expect(JSON.parse(saved!).mainVolume).toBe(3.25);
  next.unmount();
});
it('open without link → Back to an applied entry preserves later edits', () => {
  open();
  const first = renderHook(() => useURLSync());
  const appliedEntry = structuredClone(history.state), url = location.href;
  first.unmount();
  edit();
  history.replaceState({}, '', '/');
  const clean = renderHook(() => useURLSync());
  clean.unmount();
  // Restore precisely the entry state the browser supplies on Back; native checks exercise real Back.
  history.replaceState(appliedEntry, '', url);
  const back = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledTimes(1);
  expect(rig.base.mainVolume).toBe(3.25);
  back.unmount();
});
it.each(['fresh navigation', 'new tab'])('%s to the original URL applies its original patch', () => {
  open();
  renderHook(() => useURLSync()).unmount();
  edit();
  open(); // New entries have no application marker, even with identical path/query.
  renderHook(() => useURLSync()).unmount();
  expect(rig.load).toHaveBeenCalledTimes(2);
  expect(rig.base.mainVolume).toBe(0);
});
it('associates the marker with the actual path/query, not a global boolean', () => {
  open();
  renderHook(() => useURLSync()).unmount();
  history.replaceState(history.state, '', '/?v=1&main_volume=7');
  renderHook(() => useURLSync()).unmount();
  expect(rig.load).toHaveBeenCalledTimes(2);
  expect(rig.base.mainVolume).toBe(7);
});
it('marks only after successful application and leaves a failed application retryable', () => {
  open();
  const before = history.state;
  rig.load.mockImplementationOnce(() => { throw Error('application failed'); });
  expect(() => renderHook(() => useURLSync())).toThrow('application failed');
  expect(history.state).toEqual(before);
  renderHook(() => useURLSync()).unmount();
  expect(rig.base.mainVolume).toBe(0);
});
it.each(['get', 'replace'])('contains history %s failures and reports limited reload protection', kind => {
  open();
  if (kind === 'get') vi.spyOn(history, 'state', 'get').mockImplementation(() => { throw Error('history unavailable'); });
  else vi.spyOn(history, 'replaceState').mockImplementation(() => { throw Error('history unavailable'); });
  const h = renderHook(() => useURLSync());
  expect(rig.base.mainVolume).toBe(0);
  expect(h.result.current.historyWarning).toBe(true);
  h.unmount();
});
it('does not overwrite a non-object history state to install its marker', () => {
  history.replaceState('router-owned', '', '/?v=1&main_volume=0');
  const h = renderHook(() => useURLSync());
  expect(history.state).toBe('router-owned');
  expect(h.result.current.historyWarning).toBe(true);
  h.unmount();
});
it('does not claim persistence when storage is denied', () => {
  open();
  vi.mocked(localStorage.getItem).mockImplementation(() => { throw Error('storage denied'); });
  const h = renderHook(() => useURLSync());
  expect(rig.base.mainVolume).toBe(0);
  expect(h.result.current.persistenceWarning).toBe(true);
  h.unmount();
});

it('reports a failed save even when an older record is still readable', () => {
  open();
  rig.load.mockImplementation(patch => { rig.base = { ...rig.base, ...patch }; });
  const h = renderHook(() => useURLSync());
  expect(rig.base.mainVolume).toBe(0);
  expect(JSON.parse(saved!).mainVolume).not.toBe(0);
  expect(h.result.current.persistenceWarning).toBe(true);
  h.unmount();
});
it('does not repeat application in StrictMode when history writes fail', () => {
  open();
  vi.spyOn(history, 'replaceState').mockImplementation(() => { throw Error('denied'); });
  const h = renderHook(() => useURLSync(), { wrapper: ({ children }) => <StrictMode>{children}</StrictMode> });
  expect(rig.load).toHaveBeenCalledTimes(1);
  expect(h.result.current.historyWarning).toBe(true);
  h.unmount();
});

it('recovers the original patch in a new document when a consumed link has no saved patch', () => {
  open(); renderHook(() => useURLSync()).unmount();
  history.replaceState({ ...history.state, __minimoogSharedLink: { ...history.state.__minimoogSharedLink, documentId: 'previous-document' } }, '');
  saved = null; rig.base = structuredClone(DEFAULT_SYNTH_STATE);
  const h = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledTimes(2);
  expect(rig.base.mainVolume).toBe(0);
  h.unmount();
});
it('retains live edits on same-document remount when saving is unavailable', () => {
  open(); renderHook(() => useURLSync()).unmount();
  edit(); saved = null;
  const h = renderHook(() => useURLSync());
  expect(rig.load).toHaveBeenCalledTimes(1);
  expect(rig.base.mainVolume).toBe(3.25);
  expect(h.result.current.persistenceWarning).toBe(true);
  h.unmount();
});
it('does not allow a matching query marker from a different path to consume this link', () => {
  open(); renderHook(() => useURLSync()).unmount();
  history.replaceState(history.state, '', '/other?v=1&main_volume=0');
  edit(); renderHook(() => useURLSync()).unmount();
  expect(rig.load).toHaveBeenCalledTimes(2);
  expect(rig.base.mainVolume).toBe(0);
});
it('reports saved edits differing from the original link without claiming a persistence failure', () => {
  open(); renderHook(() => useURLSync()).unmount(); edit();
  const h = renderHook(() => useURLSync());
  expect(h.result.current.usingSavedEdits).toBe(true);
  expect(h.result.current.persistenceWarning).toBe(false);
  expect(rig.base.mainVolume).toBe(3.25);
  h.unmount();
});

it('query-only recovery never clears or rewrites synth, preferences, identity or layout storage', () => {
  open(); const h = renderHook(() => useURLSync());
  vi.mocked(localStorage.clear).mockClear(); vi.mocked(localStorage.setItem).mockClear(); vi.mocked(localStorage.removeItem).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {}); // jsdom cannot navigate; native checks verify the actual navigation.
  h.result.current.openWithoutLink();
  expect(localStorage.clear).not.toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(localStorage.removeItem).not.toHaveBeenCalled();
  h.unmount();
});
