import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'delay-mutations-')),source=await fs.readFile('public/audio/audio-processors/delay-processor.js','utf8'),rows=[];
const old=await fs.readFile('scripts/fixtures/historical-delay-processor.txt','utf8');
for(const [name,code,pattern]of [
 ['historical',old,'delay echoes at 96000'],
 ['clear-invalid',source.replace('    // Update delay time if changed','    if(!Number.isFinite(currentDelayTime)||currentDelayTime<.001||currentDelayTime>2)this.delayBuffer.fill(0);\n    // Update delay time if changed'),'invalid time retains'],
 ['reposition-invalid',source.replace('    // Update delay time if changed','    if(!Number.isFinite(currentDelayTime)||currentDelayTime<.001||currentDelayTime>2)this.readIndex=0;\n    // Update delay time if changed'),'invalid time retains'],
 ['omit-wet',source.replace('drySignal + wetSignal','drySignal'),'dry/wet mixing'],
 ['fixed-allocation',source.replace('Math.ceil(sampleRate * 2)','44100 * 2'),'delay echoes at 96000'],
 ['signed-wrap',source.replace('((this.writeIndex - delaySamples) % this.bufferSize + this.bufferSize) % this.bufferSize','(this.writeIndex - delaySamples) % this.bufferSize'),'delay echoes at 48000'],
 ['fractional-tap',source.replace('Math.floor(this.delayTime * sampleRate)','this.delayTime * sampleRate'),'delay echoes at 44100'],
 ['short-ring',source.replace('Math.ceil(sampleRate * 2)','Math.ceil(sampleRate * 2) - 1'),'delay echoes at 44100'],
 ['accept-invalid',source.replace('Number.isFinite(currentDelayTime) && currentDelayTime >= 0.001 &&\n        currentDelayTime <= 2 && ',' '),'invalid time retains'],
 ['clamp-invalid',source.replace('const currentDelayTime = parameters.delayTime','const currentDelayTime = parameters.delayTime').replace('this.delayTime;\n    const currentFeedback','this.delayTime;\n    // mutation below\n    const currentFeedback').replace('const currentDelayTime =','let currentDelayTime =').replace('    // Update delay time if changed','    currentDelayTime = Math.max(.001,Math.min(2,currentDelayTime));\n    // Update delay time if changed'),'invalid time retains'],
 ['write-before-read',source.replace('// Read delayed sample','this.delayBuffer[this.writeIndex] = inputSample;\n        // Read delayed sample'),'delay echoes at 44100'],
]){
 assert.notEqual(code,source,name);const file=path.join(dir,name+'.js');await fs.writeFile(file,code);
 const r=spawnSync('node',['--test',`--test-name-pattern=${pattern}`,'scripts/delay-runtime.check.mjs'],{env:{...process.env,DELAY_PROCESSOR:file},encoding:'utf8',maxBuffer:8*1024*1024});const log=r.stdout+r.stderr;assert.equal(r.status,1,name);assert.match(log,/AssertionError/);assert.ok(!/SyntaxError:|ReferenceError:|TypeError:/.test(log));rows.push({name,rejected:true,failures:log.split('\n').filter(l=>l.startsWith('✖')).slice(0,5)});
}
console.log(JSON.stringify(rows,null,2));if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(rows,null,2)+'\n');
