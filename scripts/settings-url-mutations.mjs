import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const root = process.cwd(), scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'settings-b-mutations-'));
const archive = spawnSync('git', ['archive', 'HEAD'], { maxBuffer: 32 * 1024 * 1024 });
assert.equal(archive.status, 0);
assert.equal(spawnSync('tar', ['-x', '-C', scratch], { input: archive.stdout }).status, 0);
await fs.symlink(path.join(root, 'node_modules'), path.join(scratch, 'node_modules'), 'dir');
const url = 'src/utils/urlUtils.ts', hook = 'src/components/Minimoog/hooks/useURLSync.ts';
const versionTests = 'src/utils/__tests__/urlVersioning.test.ts';
const storageTests = 'src/utils/__tests__/settingsValidation.test.ts';
const hookTests = 'src/components/Minimoog/hooks/__tests__/useURLSync.test.tsx';
for (const file of [url, hook, versionTests, storageTests, hookTests,
  'src/components/CopyUrl/hooks/useCopyUrl.ts', 'src/components/Toast/__tests__/toastCallers.test.tsx',
  'src/utils/__tests__/urlCompatibility.test.ts', 'src/utils/__tests__/fixtures/url-v0.json']) {
  await fs.mkdir(path.dirname(path.join(scratch, file)), { recursive: true });
  await fs.copyFile(path.join(root, file), path.join(scratch, file));
}
const rows = [];
function reject(name, file, pattern) {
  const result = spawnSync('npm', ['run', 'test:run', '--', file, '-t', pattern], { cwd: scratch, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const log = result.stdout + result.stderr;
  assert.equal(result.status, 1, name + '\n' + log);
  assert.match(log, /AssertionError/, name + '\n' + log);
  assert.doesNotMatch(log, /Failed to resolve import|No test files found|SyntaxError:|ReferenceError:/);
  rows.push({ name, rejected: true, assertions: log.split('\n').map(s => s.trim()).filter(s => s.startsWith('AssertionError:') || s.startsWith('Tests ')) });
}
const f = path.join(scratch, url), current = await fs.readFile(f, 'utf8');
try {
  const historical = spawnSync('git', ['show', '3d6b147:' + url], { encoding: 'utf8' });
  assert.equal(historical.status, 0);
  await fs.writeFile(f, historical.stdout);
  reject('merged-PR38-grouped-delay-startup', versionTests, 'defaults invalid grouped delay token');
} finally { await fs.writeFile(f, current); }
for (const [name, file, before, after, test, pattern] of [
  ['numeric-prefix', url, 'parseCompleteNumber(raw)', 'parseFloat(raw)', versionTests, 'defaults invalid grouped delay token'],
  ['skip-domain-check', url, 'SETTINGS_FIELDS[URL_FIELDS[key]](value)', 'value !== undefined && value !== null', versionTests, 'URL boundary'],
  ['ignore-v0-gates', url, 'if (params.has(gate))', 'if(true)', 'src/utils/__tests__/urlCompatibility.test.ts', 'version-zero'],
  ['admit-unknown-version', url, 'if (version === undefined) return { status: "unsupported" };', 'if (version === undefined) return {status:"ok",state:{mainVolume:10}};', versionTests, 'ignores unsupported'],
  ['reset-missing-v1-siblings', url, 'structuredClone(get(safeBase, root))', 'structuredClone(get(DEFAULT_SYNTH_STATE, root))', versionTests, 'without resetting missing siblings'],
  ['unsafe-writer', url, 'const state = validatePersistedSettings(input).settings;', 'const state = input as PersistentSynthState;', versionTests, 'safe writer'],
  ['external-consent', url, '.external.enabled = false;', '.external.enabled = true;', versionTests, 'external consent'],
  ['clear-link-timer', hook, '  useEffect(() => {', '  useEffect(() => {\n    setTimeout(() => window.history.replaceState({}, "", window.location.pathname), 10000);', hookTests, 'historical clearing deadline'],
  ['skip-consent-repair-persistence', 'src/utils/settingsContract.ts', 'if (settings.mixer.external.enabled) repaired = true;', '', storageTests, 'external consent-only repair'],
  ['skip-unknown-repair-persistence', 'src/utils/settingsContract.ts', 'if (!record(raw) || Object.keys(source).some(key => !Object.prototype.hasOwnProperty.call(defaults, key)))', 'if (!record(raw))', storageTests, 'unknown field-only repair'],
]) {
  const filePath = path.join(scratch, file), original = await fs.readFile(filePath, 'utf8');
  assert.ok(original.includes(before), name + ' anchor');
  try { await fs.writeFile(filePath, original.replace(before, after)); reject(name, test, pattern); }
  finally { await fs.writeFile(filePath, original); }
}
if (process.argv[2]) await fs.writeFile(process.argv[2], JSON.stringify(rows, null, 2) + '\n');
console.log(JSON.stringify(rows, null, 2));
