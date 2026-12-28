import { expect, it, vi } from 'vitest';
import { parseCompleteNumber } from '../settingsPrimitives';

it.each(['1'.repeat(1024) + 'x', '0'.repeat(65), ' '.repeat(100000) + '0'])('rejects oversized tokens before trimming or regex work (%#)', token => {
  const regex = vi.spyOn(RegExp.prototype, 'test');
  const trim = vi.spyOn(String.prototype, 'trim');
  const result = parseCompleteNumber(token);
  const regexCalls = regex.mock.calls.length, trimCalls = trim.mock.calls.length;
  regex.mockRestore(); trim.mockRestore();
  expect(result).toBeUndefined();
  expect(regexCalls).toBe(0);
  expect(trimCalls).toBe(0);
});
it('accepts the exact 64-character limit and ordinary supported forms', () => {
  expect(parseCompleteNumber('0'.repeat(63) + '1')).toBe(1);
  for (const text of ['0', '+0', '-1.25', '.25', '1e-3', '-.25E+1', ' 2.5 ']) expect(parseCompleteNumber(text)).toBe(Number(text));
});
