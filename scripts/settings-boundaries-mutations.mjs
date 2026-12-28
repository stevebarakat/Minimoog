import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const root=process.cwd(), scratch=await fs.mkdtemp(path.join(os.tmpdir(),'settings-c-mutations-'));
const archive=spawnSync('git',['archive','HEAD'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);
assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const changed=spawnSync('git',['diff','--name-only','HEAD'],{encoding:'utf8'}).stdout.trim().split('\n');
const added=spawnSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).stdout.trim().split('\n');
for(const file of [...changed,...added].filter(f=>f.startsWith('src/')||f.startsWith('scripts/'))){await fs.mkdir(path.dirname(path.join(scratch,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(scratch,file));}
const rows=[],tests='src/utils/__tests__/settingsValidationC.test.ts',hook='src/components/Minimoog/hooks/useURLSync.ts',hookTests='src/components/Minimoog/hooks/__tests__/useURLSync.test.tsx';
function reject(name,file,pattern){const r=spawnSync('npm',['run','test:run','--',file,'-t',pattern],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;assert.equal(r.status,1,name+'\n'+log);assert.match(log,/AssertionError/,name+'\n'+log);assert.doesNotMatch(log,/Failed to resolve import|SyntaxError:|ReferenceError:|No test files found/);rows.push({name,rejected:true,assertions:log.split('\n').map(x=>x.trim()).filter(x=>x.startsWith('Tests ')||x.startsWith('AssertionError:'))});}
for(const[name,file,test,pattern]of[
 ['historical-full-state-identity','src/utils/presetIdentity.ts',tests,'all 1225'],
 ['historical-preference-types','src/utils/typedStorage.ts',tests,'validates preference'],
 ['historical-shallow-application','src/store/actions/synthActions.ts',tests,'deep-completes partial'],
 ['historical-damaged-export','src/utils/presetConversionUtils.ts',tests,'damaged exports'],
 ['historical-consumed-link-loss',hook,hookTests,'new document when a consumed'],
]){const p=path.join(scratch,file),current=await fs.readFile(p,'utf8');const old=spawnSync('git',['show',(name==='historical-full-state-identity'?'1235933':'9c92a7d')+':'+file],{encoding:'utf8'});assert.equal(old.status,0);try{await fs.writeFile(p,old.stdout);reject(name,test,pattern);}finally{await fs.writeFile(p,current);}}
for(const[name,file,before,after,test,pattern]of[
 ['omit-startup-identity-save','src/store/actions/synthActions.ts','    savePresetIdentity(newState.presetId ?? null);','',tests,'fresh startup →'],
 ['missing-delay-defaults','src/utils/presetConversionUtils.ts','fullLegacyPreset && isPlainRecord(value) ? { ...defaults, ...value } : value','value',tests,'historical missing delay defaults'],
 ['external-input-admission','src/utils/settingsContract.ts','patch.mixer.external.enabled = false','patch.mixer.external.enabled = true',tests,'historical missing delay defaults'],
 ['omit-successful-reset-reload','src/components/ErrorBoundary/ErrorBoundary.tsx','(this.props.reload ?? (() => window.location.reload()))(); else','void 0; else','src/components/ErrorBoundary/__tests__/resetFeedback.test.tsx','reloads exactly once'],
 ['admit-wrong-option-types','src/utils/settingsPrimitives.ts','typeof value === "boolean"','value !== undefined',tests,'validates preference'],
 ['admit-unknown-panels','src/utils/uiSettingsContract.ts','EFFECT_IDS.some(id => id === value)','typeof value === "string"',tests,'retains known panel'],
 ['skip-coordinate-finite-checks','src/utils/uiSettingsContract.ts','isFiniteNumber(position.x) && isFiniteNumber(position.y)','true',tests,'rejects malformed coordinate'],
 ['discard-preset-siblings','src/utils/settingsContract.ts','{ ...(previous[key] as Record<string, unknown>), ...overlay(','{ ...overlay(',tests,'partial preset conversion'],
 ['admit-runtime-fields','src/utils/settingsContract.ts','  return { patch, repaired };','  Object.assign(patch,input);\n  return { patch, repaired };',tests,'deep-completes partial'],
 ['retain-identity-after-edits','src/store/actions/synthActions.ts','if (state.presetId && matchingPresetId(state.presetId, newState) !== state.presetId)','if (false)',tests,'true edits'],
 ['mutate-factory-order','src/components/PresetsDropdown/hooks/usePresetsDropdown.ts','? [...presets]','? presets','src/components/PresetsDropdown/hooks/__tests__/usePresetsDropdown.test.tsx','sorts a copy'],
 ['abort-partial-reset','src/utils/typedStorage.ts','catch (error) { logger.warn("Unable to reset saved settings:", error); }','catch (error) { logger.warn("Unable to reset saved settings:", error); return result; }',tests,'reports partial reset'],
 ['drop-consumed-link-recovery',hook,'(!alreadyApplied || (!stored && !sameDocument))','(!alreadyApplied)',hookTests,'new document when a consumed'],
 ['ignore-history-path',hook,'marker.url === identity','String(marker.url).split("?")[1] === window.location.search.slice(1)',hookTests,'different path'],
 ['suppress-history-warnings',hook,'} catch { setHistoryWarning(true); }','} catch { setHistoryWarning(false); }',hookTests,'history get failures'],
 ['clear-storage-on-recovery',hook,'openWithoutLink: () => window.location.assign(window.location.pathname + window.location.hash)','openWithoutLink: () => {localStorage.clear();window.location.assign(window.location.pathname + window.location.hash);}',hookTests,'query-only recovery'],
]){const p=path.join(scratch,file),original=await fs.readFile(p,'utf8');assert.ok(original.includes(before),name+' anchor');try{await fs.writeFile(p,original.replace(before,after));reject(name,test,pattern);}finally{await fs.writeFile(p,original);}}
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(rows,null,2)+'\n');console.log(JSON.stringify(rows,null,2));
