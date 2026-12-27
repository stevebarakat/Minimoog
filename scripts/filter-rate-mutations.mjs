import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'filter-rate-mutations-'));
const source=await fs.readFile('public/audio/moog-filters/huovilainen/huovilainenFilterKernel.c','utf8');
const processor=await fs.readFile('public/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js','utf8');
const results=[];
function reject(name,env,pattern){
 const r=spawnSync('node',['--test',`--test-name-pattern=${pattern}`,'scripts/filter-sample-rate.check.mjs'],{env:{...process.env,...env},encoding:'utf8'});
 const log=r.stdout+r.stderr;assert.equal(r.status,1,name);assert.match(log,/AssertionError/);assert.ok(!/TypeError:|LinkError:|ReferenceError:|SyntaxError:/.test(log));results.push({name,rejected:true,assertions:log.split('\n').filter(s=>s.includes('✖')||s.includes('AssertionError')).slice(0,6)});
}
for(const [name,before,after,pattern]of [
 ['fixed-44100','float nextRate = (float)rate;','float nextRate = 44100.0f;','actual-rate response.*96000'],
 ['double-oversampling','double f = fc * 0.5;','double f = fc * 0.25;','actual-rate response.*44100'],
 ['fixed-resonance-smoothing','cutoffSmoothing = resonanceSmoothing = nextSmoothing;','cutoffSmoothing = nextSmoothing; resonanceSmoothing = 0.1f;','actual-rate resonance smoothing.*96000'],
 ['fixed-Hz-clamp','fc = fmin(fc, 0.48);','fc = fmin(fc, 21168.0 / rate);','normalized cutoff clamp.*96000'],
 ['omit-DC','(float)pow((double)0.995f, 44100.0 / nextRate)','0.995f','time constants.*96000'],
 ['omit-smoothing','(float)(1.0 - pow(1.0 - (double)0.1f, 44100.0 / nextRate))','0.1f','time constants.*96000'],
]){
 assert.ok(source.includes(before));const c=path.join(scratch,name+'.c'),wasm=path.join(scratch,name+'.wasm');await fs.writeFile(c,source.replace(before,after));const build=spawnSync('emcc',['-O3','-sSIDE_MODULE=1',c,'-o',wasm],{encoding:'utf8'});assert.equal(build.status,0,build.stderr);reject(name,{RATE_BINARY:wasm},pattern);
}
for(const [name,before,after]of [
 ['omit-setter','exports.setSampleRate(sampleRate) !== 1','false'],
 ['setter-before-init','        exports.init();','        exports.setSampleRate(sampleRate);\n        exports.init();'],
]){assert.ok(processor.includes(before));const p=path.join(scratch,name+'.js');await fs.writeFile(p,processor.replace(before,after));reject(name,{RATE_PROCESSOR:p},'processor initialization.*valid');}
const old=spawnSync('git',['show','6f8b71d:public/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm'],{maxBuffer:4*1024*1024});assert.equal(old.status,0);const binary=path.join(scratch,'historical.wasm');await fs.writeFile(binary,old.stdout);reject('historical-no-interface',{RATE_BINARY:binary},'actual-rate response.*96000');
console.log(JSON.stringify(results,null,2));if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(results,null,2)+'\n');
