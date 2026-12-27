// Isolated historical/mutation rejection; never edits the working production tree.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'minimoog-osc3-off-'));
const archive=spawnSync('git',['archive','3ee013e'],{cwd:root,maxBuffer:32*1024*1024});assert.equal(archive.status,0);
assert.equal(spawnSync('tar',['-x','-C',scratch],{input:archive.stdout}).status,0);
await fs.symlink(path.join(root,'node_modules'),path.join(scratch,'node_modules'),'dir');
const fixture='src/components/Minimoog/hooks/__tests__/osc3KeyboardOff.test.ts';
await fs.copyFile(path.join(root,fixture),path.join(scratch,fixture));
const results=[];
async function reject(name){
 const run=spawnSync('npm',['run','test:run','--',fixture],{cwd:scratch,encoding:'utf8',maxBuffer:8*1024*1024});
 const log=run.stdout+run.stderr;await fs.writeFile(path.join(scratch,`${name}.log`),log);
 assert.equal(run.status,1,name);assert.match(log,/AssertionError:/,name);assert.ok(!/TypeError:|ReferenceError:|SyntaxError:/.test(log),name);
 results.push({name,summary:log.split('\n').map(s=>s.trim()).filter(s=>s.startsWith('Tests ')),fixtureExceptions:0});
}
await reject('historical-main-3ee013e');
const historicalFactory=path.join(scratch,'src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
const historicalText=await fs.readFile(historicalFactory,'utf8');
await fs.writeFile(historicalFactory,historicalText.replace(' && (oscillatorKey !== "oscillator3" || osc3Control)',''));
await reject('historical-unmute-only');
const owner='src/components/OscillatorBank/audio/voiceFrequency.ts';
const factory='src/components/OscillatorBank/hooks/useOscillatorFactory.ts';
const frequency='src/utils/frequencyUtils.ts';
for(const f of [owner,factory,frequency,'src/components/OscillatorBank/audio/baseOscillator.ts','src/types/audio.ts','src/components/Minimoog/hooks/useModulationSources.ts'])await fs.copyFile(path.join(root,f),path.join(scratch,f));
const mutations=[
 ['normal-range-drift','src/components/OscillatorBank/audio/baseOscillator.ts','"8": 1,','"8": 0.5,'],
 ['global-floor-lowered',frequency,'), 20, ceiling)', '), 0, ceiling)'],
 ['historical-lo', 'src/components/OscillatorBank/audio/baseOscillator.ts','lo: 1 / 128','lo: 0.5'],
 ['slow-synthetic-lo','src/components/Minimoog/hooks/useModulationSources.ts','oscillator3.range === "lo" ? 5 : baseFreq * rangeMultiplier','baseFreq * rangeMultiplier'],
 ['mixer-muted',factory,'const gain = state.enabled','const gain = state.enabled && (oscillatorKey !== "oscillator3" || osc3Control)'],
 ['fixed-range-only',owner,'this.fixedHz === null || rangeChanged','this.fixedHz === null'],
 ['freeze-logical-notes',owner,'  setNote(frequency: number, seconds: number) {','  setNote(frequency: number, seconds: number) {\n    if (this.fixedHz !== null) return;'],
 ['rebase-from-fixed',owner,'const current = this.trackedAt(now);','const current = this.schedule.valueAt(now);'],
 ['retune-from-fixed',owner,'const now = this.context.currentTime, current = this.trackedAt(now);','const now = this.context.currentTime, current = this.schedule.valueAt(now);'],
 ['delay-rejoin-deadline',owner,'Math.min(this.rejoinEnd, future[0]?.time ?? Infinity)','Math.max(this.rejoinEnd, future[0]?.time ?? this.rejoinEnd)'],
 ['semitone-off-knob',frequency,'* 3 / 8','/ 12'],
 ['instant-fixed',owner,'this.range(), this.context.sampleRate) * this.range(), now + PITCH_TRANSITION)','this.range(), this.context.sampleRate) * this.range(), now)'],
];
for(const [name,file,before,after]of mutations){
 const target=path.join(scratch,file),original=await fs.readFile(target,'utf8');assert.ok(original.includes(before),name);
 try{await fs.writeFile(target,original.replace(before,after));await reject(name);}finally{await fs.writeFile(target,original);}
}
const evidence={baseline:'3ee013e',scratch,results};console.log(JSON.stringify(evidence,null,2));
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
