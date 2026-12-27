import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'minimoog-review-followup-'));
const archive=spawnSync('git',['archive','72d836c'],{cwd:root,maxBuffer:32*1024*1024});assert.equal(archive.status,0);
const extract=spawnSync('tar',['-x','-C',scratch],{input:archive.stdout});assert.equal(extract.status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const files=['src/components/Minimoog/hooks/__tests__/useAudioNodes.test.ts','src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts'];
for(const f of files)await fs.copyFile(path.join(root,f),path.join(scratch,f));
const envelope='src/components/Minimoog/hooks/useFilterEnvelope.ts',parameters='src/components/Minimoog/hooks/useFilterParameters.ts',modulation='src/components/Minimoog/hooks/useFilterModulation.ts';
const mutations=[
 ['omit-noteOctaves',envelope,'            noteOctaves,\n',''],
 ['stale-rendered-note',envelope,'const selected = note ?? (typeof activeKeys === "string" ? activeKeys : activeKeys?.note);','const selected = typeof activeKeys === "string" ? activeKeys : activeKeys?.note;'],
 ['omit-noteTracking',envelope,'filterNode.port.postMessage({ noteTracking: { octaves: noteOctaves } });','filterNode.port.postMessage({ noteTracking: { octaves: 0 } });'],
 ['restart-source-sampler',modulation,'}, [audioContext, filterNode, filterModulationOn]);','}, [audioContext, filterNode, filterModulationOn, getModSignal]);'],
];
for(const control of ['filterCutoff','filterContourAmount','keyboardControl1','keyboardControl2']){
 const before='[audioContext, filterNode, filterCutoff, filterContourAmount, keyboardControl1, keyboardControl2]';
 mutations.push([`omit-${control}-dependency`,parameters,before,before.replace(`, ${control}`,'')]);
}
const results=[];
for(const [name,file,before,after]of mutations){
 const target=path.join(scratch,file),original=await fs.readFile(target,'utf8');assert.ok(original.includes(before),name);
 try{
  await fs.writeFile(target,original.replace(before,after));
  const run=spawnSync('npm',['run','test:run','--',...files],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});
  const log=run.stdout+run.stderr;await fs.writeFile(path.join(scratch,`${name}.log`),log);
  assert.equal(run.status,1,name);assert.match(log,/AssertionError:/,name);assert.ok(!/TypeError:|ReferenceError:|SyntaxError:/.test(log),name);
  results.push({mutation:name,summary:log.split('\n').map(s=>s.trim()).filter(s=>s.startsWith('Tests ')),fixtureExceptions:0});
 }finally{await fs.writeFile(target,original);}
}
const evidence={baseline:'72d836c',scratch,results};console.log(JSON.stringify(evidence,null,2));
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
