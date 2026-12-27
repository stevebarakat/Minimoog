import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=process.cwd(),scratch=await fs.mkdtemp(path.join(os.tmpdir(),'minimoog-power-policy-'));
const archive=spawnSync('git',['archive','bf35457'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const midi='src/components/Minimoog/hooks/__tests__/midiReadiness.test.tsx',osc='src/components/Minimoog/hooks/__tests__/osc3KeyboardOff.test.ts',handler='src/components/Keyboard/hooks/useMidiMessageHandler.ts',source='src/components/Minimoog/hooks/useModulationSources.ts';
for(const f of [midi,osc])await fs.copyFile(path.join(root,f),path.join(scratch,f));
const results=[];
async function reject(name,test){const run=spawnSync('npm',['run','test:run','--',test],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024}),log=run.stdout+run.stderr;await fs.writeFile(path.join(scratch,name+'.log'),log);assert.equal(run.status,1,name);assert.match(log,/AssertionError:/,name);assert.ok(!/TypeError:|ReferenceError:|SyntaxError:/.test(log),name);results.push({name,summary:log.split('\n').map(s=>s.trim()).filter(s=>s.startsWith('Tests '))});}
await reject('historical-off-time-admission',midi);
await fs.copyFile(path.join(root,handler),path.join(scratch,handler));
for(const [name,file,before,after,test]of [
 ['readiness-as-power',handler,'context && isInstrumentPoweredOff(context)','!useSynthStore.getState().audioContext.isReady',midi],
 ['browser-suspension-as-power',handler,'context && isInstrumentPoweredOff(context)','context?.state === "suspended"',midi],
 ['incorrect-normal-modulation-rate',source,'baseFreq * rangeMultiplier;','baseFreq * rangeMultiplier * .5;',osc],
]){const f=path.join(scratch,file),original=await fs.readFile(f,'utf8');assert.ok(original.includes(before),name);try{await fs.writeFile(f,original.replace(before,after));await reject(name,test);}finally{await fs.writeFile(f,original);}}
const evidence={baseline:'bf35457',results};console.log(JSON.stringify(evidence,null,2));if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(evidence,null,2));
