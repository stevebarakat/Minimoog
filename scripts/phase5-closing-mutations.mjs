import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
const root=process.cwd(),scratch=await fs.mkdtemp(path.join(os.tmpdir(),'phase5-closing-'));
const archive=spawnSync('git',['archive','0b27b77'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const midi='src/components/Minimoog/hooks/__tests__/midiReadiness.test.tsx',filter='src/components/Minimoog/hooks/__tests__/useAudioNodes.test.ts',handler='src/components/Keyboard/hooks/useMidiMessageHandler.ts',envelope='src/components/Minimoog/hooks/useFilterEnvelope.ts';
for(const f of [midi,filter])await fs.copyFile(path.join(root,f),path.join(scratch,f));
const results=[];
for(const [name,file,before,after,test,pattern]of [
 ['reject-browser-suspension',handler,'context && isInstrumentPoweredOff(context)','context?.state === "suspended"',midi,/accepts browser-suspended notes/],
 ['omit-owned-octaves',envelope,'            noteOctaves,','            noteOctaves: 0,',filter,/supplies exact owned octaves/],
 ['omit-fallback',envelope,'const selected = note ?? (typeof activeKeys === "string" ? activeKeys : activeKeys?.note);','const selected = note;',filter,/rendered-note fallback/],
 ['extra-cutoff-writer',envelope,'          filterNode.port.postMessage({\n            noteOctaves,','          filterNode.port.postMessage({ setEnvelopeCutoff: baseCutoff });\n          filterNode.port.postMessage({\n            noteOctaves,',filter,/supplies exact owned octaves/],
]){const f=path.join(scratch,file),original=await fs.readFile(f,'utf8');assert.ok(original.includes(before));try{await fs.writeFile(f,original.replace(before,after));const r=spawnSync('npm',['run','test:run','--',test],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;await fs.writeFile(path.join(scratch,name+'.log'),log);assert.equal(r.status,1,name);assert.match(log,/AssertionError:/);assert.match(log.split("\n").filter(line => line.includes(" FAIL ")).join("\n"),pattern);assert.ok(!/TypeError:|ReferenceError:|SyntaxError:/.test(log));results.push({name,summary:log.split('\n').map(x=>x.trim()).filter(x=>x.startsWith('Tests '))});}finally{await fs.writeFile(f,original);}}
console.log(JSON.stringify(results,null,2));if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(results,null,2));
