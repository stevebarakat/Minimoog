import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const root=process.cwd(), scratch=await fs.mkdtemp(path.join(os.tmpdir(),'phase9a-mutations-'));
const archive=spawnSync('git',['archive','HEAD'],{maxBuffer:32*1024*1024});assert.equal(archive.status,0);
assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const changed=spawnSync('git',['diff','--name-only','HEAD'],{encoding:'utf8'}).stdout.trim().split('\n');
const added=spawnSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).stdout.trim().split('\n');
for(const file of [...changed,...added].filter(f=>f.startsWith('src/')||f.startsWith('scripts/'))){await fs.mkdir(path.dirname(path.join(scratch,file)),{recursive:true});await fs.copyFile(path.join(root,file),path.join(scratch,file));}
const rows=[];
function reject(name,file,pattern){const r=spawnSync('npm',['run','test:run','--',file,'-t',pattern],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;assert.equal(r.status,1,name+'\n'+log);assert.match(log,/AssertionError|Error: expect\(/,name+'\n'+log);assert.doesNotMatch(log.split('Failed Tests')[1]??log,/Failed to resolve import|SyntaxError:|ReferenceError:|No test files found/);rows.push({name,rejected:true,assertions:log.split('\n').map(x=>x.trim()).filter(x=>x.startsWith('Tests ')||x.startsWith('AssertionError:')||x.startsWith('Error: expect('))});}
const wheel='src/components/Wheel/Wheel.tsx',wheelTests='src/components/Wheel/__tests__/Wheel.interaction.test.tsx',keys='src/components/Keyboard/hooks/usePianoKeyInteraction.ts',keyTests='src/components/Keyboard/__tests__/Keyboard.accessibility.test.tsx',dialog='src/components/Onboarding/components/OnboardingTooltip.tsx',dialogTests='src/components/Onboarding/__tests__/OnboardingDialog.test.tsx',midi='src/components/Toolbar/components/MidiStatus.tsx',midiTests='src/components/Toolbar/__tests__/MidiStatus.test.tsx';
for(const[name,file,before,after,test,pattern]of[
 ['omit-wheel-capture',wheel,'event.currentTarget.setPointerCapture?.(event.pointerId);','',wheelTests,'captures and ends'],
 ['omit-wheel-cancel',wheel,'onPointerCancel={event => { if (pointer.current === event.pointerId) finish(); }}','onPointerCancel={() => {}}',wheelTests,'pointerCancel'],
 ['allow-disabled-wheel-keys',wheel,'if (isDisabled) return;','',wheelTests,'ignores pointer and keyboard'],
 ['omit-key-cancel',keys,'onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => { if (gesture.current?.id === event.pointerId) finish(); },','onPointerCancel: () => {},',keyTests,'cancel and capture loss'],
 ['delay-dialog-completion',dialog,'onComplete={onComplete}','onComplete={() => {setTimeout(onComplete,250);}}',dialogTests,'completes synchronously'],
 ['restore-nonfocusable-power',dialog,"document.querySelector('[data-testid=\"power-button\"]')?.closest('label')?.focus();","document.querySelector<HTMLElement>('[aria-label=\"Power Switch\"]')?.focus();",dialogTests,'focusable power label'],
 ['drop-retry-while-pending',midi,'(showRetry || error)','error',midiTests,'keeps retry focused'],
 ['allow-duplicate-pending-retry',midi,'if (!isRetrying) resetMidiState();','resetMidiState();',midiTests,'keeps retry focused'],
]){const p=path.join(scratch,file),original=await fs.readFile(p,'utf8');assert.ok(original.includes(before),name+' anchor');try{await fs.writeFile(p,original.replace(before,after));reject(name,test,pattern);}finally{await fs.writeFile(p,original);}}
for(const[name,file,test,pattern]of[
 ['historical-mouse-only-wheel',wheel,wheelTests,'captures and ends'],
 ['historical-unnamed-keys','src/components/Keyboard/components/WhiteKey.tsx',keyTests,'names white/sharp'],
]){const p=path.join(scratch,file),current=await fs.readFile(p,'utf8'),old=spawnSync('git',['show','f76271a:'+file],{encoding:'utf8'});assert.equal(old.status,0);try{await fs.writeFile(p,old.stdout);reject(name,test,pattern);}finally{await fs.writeFile(p,current);}}
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(rows,null,2)+'\n');await fs.rm(scratch,{recursive:true,force:true});console.log(JSON.stringify(rows,null,2));
