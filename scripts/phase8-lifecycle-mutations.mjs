import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const root=process.cwd(), scratch=await fs.mkdtemp(path.join(os.tmpdir(),'phase8-mutations-'));
const archive=spawnSync('git',['archive','HEAD'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);
assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const changed=spawnSync('git',['diff','--name-only','HEAD'],{encoding:'utf8'}).stdout.trim().split('\n');
const added=spawnSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).stdout.trim().split('\n');
for(const file of [...changed,...added].filter(f=>f.startsWith('src/')||f.startsWith('scripts/'))){await fs.mkdir(path.dirname(path.join(scratch,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(scratch,file));}
const rows=[];
function reject(name,file,pattern){const r=spawnSync('npm',['run','test:run','--',file,'-t',pattern],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;assert.equal(r.status,1,name+'\n'+log);assert.match(log,/AssertionError/,name+'\n'+log);assert.doesNotMatch(log.split('Failed Tests')[1]??log,/Failed to resolve import|SyntaxError:|ReferenceError:|No test files found/);rows.push({name,rejected:true,assertions:log.split('\n').map(x=>x.trim()).filter(x=>x.startsWith('Tests ')||x.startsWith('AssertionError:'))});}
const device='src/components/Keyboard/hooks/useMidiDeviceSetup.ts',deviceTests='src/components/Keyboard/hooks/__tests__/useMidiDeviceSetup.test.tsx',audit='src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts';
for(const[name,file,before,after,test,pattern]of[
 ['omit-hidden-release','src/components/Minimoog/Minimoog.tsx','    synthObj?.releaseAllNotes?.();','', 'src/components/Minimoog/__tests__/Minimoog.integration.test.tsx','suspends and releases'],
 ['retain-hidden-owners','src/components/Minimoog/hooks/useEnvelopes.ts','for (const [key, entry] of held.current) if (entry.generation === generation) held.current.delete(key);\n        triggerRelease();','triggerRelease();', 'src/components/Minimoog/hooks/__tests__/midiReadiness.test.tsx','viewport retirement'],
 ['omit-pending-feedback',device,'    setIsRetrying(true);\n    setPermissionState("prompt");','    setIsRetrying(false);\n    setPermissionState("prompt");',deviceTests,'publishes pending'],
 ['omit-connection-count',device,'if (active) setConnectedInputs(inputs.size);','',deviceTests,'publishes pending'],
 ['omit-initialization-width-guard','src/hooks/useAudioContext.ts','    if (window.matchMedia("(max-width: 760px)").matches) return;','',audit,'unsupported viewport rejects initialization'],
 ['omit-resume-width-guard','src/components/Minimoog/hooks/useAudioContextManagement.ts','    if (window.matchMedia("(max-width: 760px)").matches) return;','',audit,'unsupported viewport rejects a stale'],
]){const p=path.join(scratch,file),original=await fs.readFile(p,'utf8');assert.ok(original.includes(before),name+' anchor');try{await fs.writeFile(p,original.replace(before,after));reject(name,test,pattern);}finally{await fs.writeFile(p,original);}}
for(const[name,file,test,pattern]of[
 ['historical-hidden-engine','src/components/Minimoog/Minimoog.tsx','src/components/Minimoog/__tests__/Minimoog.integration.test.tsx','suspends and releases'],
 ['historical-midi-feedback',device,deviceTests,'publishes pending'],
]){const p=path.join(scratch,file),current=await fs.readFile(p,'utf8'),old=spawnSync('git',['show','dc814c0:'+file],{encoding:'utf8'});assert.equal(old.status,0);try{await fs.writeFile(p,old.stdout);reject(name,test,pattern);}finally{await fs.writeFile(p,current);}}
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(rows,null,2)+'\n');console.log(JSON.stringify(rows,null,2));
