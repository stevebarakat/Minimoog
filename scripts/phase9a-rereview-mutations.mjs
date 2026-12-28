import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const root=process.cwd(), scratch=await fs.mkdtemp(path.join(os.tmpdir(),'pr42-rereview-'));
const archive=spawnSync('git',['archive','HEAD'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);
assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const changed=spawnSync('git',['diff','--name-only','HEAD'],{encoding:'utf8'}).stdout.trim().split('\n');
const added=spawnSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).stdout.trim().split('\n');
for(const file of [...changed,...added].filter(f=>f.startsWith('src/')||f.startsWith('scripts/'))){await fs.mkdir(path.dirname(path.join(scratch,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(scratch,file));}
const rows=[];
function reject(name,file,pattern){const r=spawnSync('npm',['run','test:run','--',file,'-t',pattern],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;assert.equal(r.status,1,name+'\n'+log);assert.match(log,/AssertionError|Error: expect\(/,name+'\n'+log);assert.doesNotMatch(log.split('Failed Tests')[1]??log,/Failed to resolve import|SyntaxError:|ReferenceError:|No test files found/);rows.push({name,rejected:true,assertions:log.split('\n').map(x=>x.trim()).filter(x=>x.startsWith('Tests ')||x.startsWith('AssertionError:')||x.startsWith('Error: expect('))});}

const keys='src/components/Keyboard/hooks/usePianoKeyInteraction.ts',tests='src/components/Minimoog/hooks/__tests__/midiReadiness.test.tsx',dialog='src/components/Onboarding/components/OnboardingTooltip.tsx',dialogTests='src/components/Onboarding/__tests__/OnboardingDialog.test.tsx';
for(const[name,file,before,after,test,pattern]of[
 ['release-before-last-contact',keys,'if (note && ![...pointers.current.values()].some(pointer => pointer.note === note))','if (note)',tests,'two contacts share'],
 ['clear-all-on-one-ending',keys,'pointers.current.delete(id);','pointers.current.clear();',tests,'two-pointer review'],
 ['replace-duplicate-pointer-down',keys,' || pointers.current.has(event.pointerId)','',tests,'two contacts share'],
 ['percentage-as-pixels',dialog,'value.trim().endsWith("%") ? extent / 100 : 1','1',dialogTests,'percentage coordinates'],
]){const p=path.join(scratch,file),original=await fs.readFile(p,'utf8');assert.ok(original.includes(before),name+' anchor');try{await fs.writeFile(p,original.replace(before,after));reject(name,test,pattern);}finally{await fs.writeFile(p,original);}}
const files=['src/components/Keyboard/Keyboard.tsx','src/components/Keyboard/components/WhiteKey.tsx','src/components/Keyboard/components/BlackKey.tsx','src/components/Keyboard/types.ts',keys];
for(const[sha,patterns]of[['9abec5e',['two-pointer review sequence 1','two-pointer review sequence 2','two-pointer review sequence 3']],['f76271a',['two contacts share a note until final pointerup']]]){
 const originals=new Map();try{for(const file of files){const old=spawnSync('git',['show',sha+':'+file],{encoding:'utf8'});if(old.status!==0){assert.equal(file,keys);continue;}const p=path.join(scratch,file);originals.set(p,await fs.readFile(p,'utf8'));await fs.writeFile(p,old.stdout);}
 for(const pattern of patterns)reject('historical-'+sha+'-'+pattern,tests,pattern);
 }finally{for(const[p,value]of originals)await fs.writeFile(p,value);}
}
const nav=path.join(scratch,'src/components/Onboarding/components/OnboardingNavigation.tsx'),original=await fs.readFile(nav,'utf8');try{const old=spawnSync('git',['show','9abec5e:src/components/Onboarding/components/OnboardingNavigation.tsx'],{encoding:'utf8'});assert.equal(old.status,0);await fs.writeFile(nav,old.stdout);reject('historical-progress-before-primary',dialogTests,'primary navigation');}finally{await fs.writeFile(nav,original);}
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(rows,null,2)+'\n');await fs.rm(scratch,{recursive:true,force:true});console.log(JSON.stringify(rows,null,2));
