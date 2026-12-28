import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ErrorBoundary from '../ErrorBoundary';
import { resetSynthSettingsResult } from '@/utils/typedStorage';
function Broken(): never { throw Error('fixture error'); }
it.each([
  [{ settingsCleared: true, identityCleared: false }, 'Saved synth settings were cleared, but the preset label could not be removed. You can reload to continue.'],
  [{ settingsCleared: false, identityCleared: true }, 'The preset label was cleared, but saved synth settings could not be removed. Check browser storage access.'],
  [{ settingsCleared: false, identityCleared: false }, 'Saved synth settings and the preset label could not be cleared. Check browser storage access.'],
] as const)('reports the actual partial reset result %j', (result, text) => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(resetSynthSettingsResult).mockReturnValue(result);
  render(<ErrorBoundary><Broken /></ErrorBoundary>);
  fireEvent.click(screen.getByRole('button', { name: 'Reset saved synth settings and reload' }));
  expect(screen.getByRole('alert')).toHaveTextContent(text);
  expect(screen.queryByRole('button', { name: 'Reload' }) !== null).toBe(result.settingsCleared);
  error.mockRestore();
});

it('reloads exactly once after a complete successful reset',()=>{
 const error=vi.spyOn(console,'error').mockImplementation(()=>{}),reload=vi.fn();
 vi.mocked(resetSynthSettingsResult).mockReturnValue({settingsCleared:true,identityCleared:true});
 render(<ErrorBoundary reload={reload}><Broken /></ErrorBoundary>);
 fireEvent.click(screen.getByRole('button',{name:'Reset saved synth settings and reload'}));
 expect(reload).toHaveBeenCalledTimes(1);error.mockRestore();
});
