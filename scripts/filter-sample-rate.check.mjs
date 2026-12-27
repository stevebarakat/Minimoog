import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile,writeFile} from 'node:fs/promises';
import vm from 'node:vm';
import {instantiateFilter,readFilterBinary,filterDirectory} from './filter-test-helpers.mjs';
import {referenceGain,referenceResponse} from '../docs/reviews/filter-rate-reference.mjs';
const binary=process.env.RATE_BINARY ? await readFile(process.env.RATE_BINARY) : await readFilterBinary();
const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b} (bound ${tol})`);
const measurements={responses:[],stress:[]};
after(async()=>{if(process.env.RATE_EVIDENCE)await writeFile(process.env.RATE_EVIDENCE,JSON.stringify(measurements,null,2));});
async function response(rate,cutoff,hz,resonance=0){
 const {exports:e,input,output}=await instantiateFilter(binary);assert.equal(typeof e.setSampleRate,"function","required WASM rate interface");assert.equal(e.setSampleRate(rate),1);e.setCutoff(cutoff);e.setResonance(resonance);
 let re=0,im=0;for(let b=0;b<Math.ceil(2*rate/128);b++){
  for(let i=0;i<128;i++)input[i]=.001*Math.sin(2*Math.PI*hz*(b*128+i)/rate);
  e.filter();for(let i=0;i<128;i++){const n=b*128+i;if(n>=rate&&n<rate*2){const phase=2*Math.PI*hz*n/rate;re+=output[i]*Math.cos(phase);im+=output[i]*Math.sin(phase);}}
 }
 return {gainDb:20*Math.log10(2*Math.hypot(re,im)/rate/.001),phase:Math.atan2(re,im)};
}
for(const rate of [44100,48000,96000])test(`actual-rate response and physical-Hz invariance ${rate}`,async()=>{
 for(const cutoff of [50,100,1000,5000])for(const hz of [20,50,100,200,400,1000,2000,4000]){
  const reference=referenceGain(44100,cutoff,hz);if(reference<=-40)continue;
  const rendered=await response(rate,cutoff,hz),actual=rendered.gainDb;
  const model=referenceResponse(rate,cutoff,hz);
  measurements.responses.push({rate,cutoff,hz,referenceDb:reference,actualDb:actual,modelDb:model.gainDb,phase:rendered.phase,modelPhase:model.phase});
  near(Math.atan2(Math.sin(rendered.phase-model.phase),Math.cos(rendered.phase-model.phase)),0,.02);
  near(actual,referenceGain(rate,cutoff,hz),.02);
  near(actual,reference,.5);
 }
});
for(const rate of [44100,48000,96000])test(`time constants and atomic invalid-rate rejection ${rate}`,async()=>{
 const a=await instantiateFilter(binary),b=await instantiateFilter(binary),e=a.exports;
 assert.equal(e.setSampleRate(rate),1);assert.equal(b.exports.setSampleRate(rate),1);
 const dc=e.getDCBlockCoefficient(),alpha=e.getParameterSmoothing();
 near(-1/(rate*Math.log(dc)),-1/(44100*Math.log(Math.fround(.995))),.000001);
 near(-128/(rate*Math.log(1-alpha)),-128/(44100*Math.log(1-Math.fround(.1))),.000001);
 for(const x of [a,b]){x.exports.setCutoff(4000);x.exports.setEnvelopeAttack(1000,2000,.1);x.exports.updateEnvelope(.05);x.input.fill(.1);x.exports.filter();}
 for(const invalid of [0,-1,NaN,Infinity,-Infinity,1e300,1e-300,1e38])assert.equal(e.setSampleRate(invalid),0);
 assert.equal(e.getSampleRate(),rate);assert.equal(e.getContourValue(),.5);assert.equal(e.getDCBlockCoefficient(),dc);assert.equal(e.getParameterSmoothing(),alpha);
 e.filter();b.exports.filter();assert.deepEqual(a.output,b.output);
 const before=e.getSmoothedCutoff(),target=e.getEffectiveCutoff();e.filter();near(e.getSmoothedCutoff(),before+(target-before)*alpha,.001);
 b.exports.filter();assert.equal(e.setSampleRate(rate),1);e.filter();b.exports.filter();assert.deepEqual(a.output,b.output);
 assert.equal(e.setSampleRate(48000),1);assert.equal(e.getContourValue(),.5);assert.equal(e.getEffectiveCutoff(),target);
 e.init();assert.equal(e.getSampleRate(),44100);assert.equal(e.getDCBlockCoefficient(),Math.fround(.995));assert.equal(e.getParameterSmoothing(),Math.fround(.1));
});
for(const rate of [44100,48000,96000])test(`finite bounded nonlinear stress ${rate}`,async()=>{
 for(const cutoff of [20,50,1000,5000,21168,100000])for(const resonance of [0,.5,1,2]){
  const {exports:e,input,output}=await instantiateFilter(binary);e.setSampleRate(rate);e.setCutoff(cutoff);e.setResonance(resonance);
  let peak=0;
  for(let b=0;b<Math.ceil(3*rate/128);b++){
   for(let i=0;i<128;i++){const n=b*128+i;input[i]=b<rate/128 ? .5*Math.sin(2*Math.PI*440*n/rate) : b<2*rate/128 ? .1 : 0;}
   e.filter();assert.ok(Number.isFinite(e.getTune())&&Number.isFinite(e.getResonanceCoefficient()));
   for(const v of output){assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));}
  }
  measurements.stress.push({rate,cutoff,resonance,seconds:3,peak});
  assert.ok(peak<200000,`nonlinear output bound ${JSON.stringify({rate,cutoff,resonance,peak})}`);
 }
});
for(const rate of [44100,48000,96000])for(const contract of ['valid','missing','rejected'])test(`processor initialization ${rate} ${contract}`,async()=>{
 const order=[];let Processor;
 const context=vm.createContext({sampleRate:rate,Float32Array,ArrayBuffer,console:{error(){}},WebAssembly:{Memory:WebAssembly.Memory,Table:WebAssembly.Table,Global:WebAssembly.Global,instantiate:async()=>{
  return {instance:{exports:{inputBufferPtr:()=>0,outputBufferPtr:()=>512,init:()=>order.push('init'),...(contract==='missing'?{}:{setSampleRate:r=>{order.push(r);return contract==='valid'?1:0;}}),filter:()=>{}}}};
 }},AudioWorkletProcessor:class{constructor(){this.port={postMessage:m=>order.push(m.type)};}},registerProcessor:(name,p)=>{assert.equal(name,'huovilainen-worklet-processor-optimized');Processor=p;}});
 vm.runInContext(await readFile(process.env.RATE_PROCESSOR ?? `${filterDirectory}/huovilainen-worklet-processor.js`,'utf8'),context);
 const p=new Processor();p.port.onmessage({data:new ArrayBuffer(8)});for(let i=0;i<20&&!order.includes('filter-ready')&&!order.includes('filter-error');i++)await new Promise(r=>setTimeout(r,1));
 assert.equal(order[0],'init');
 if(contract==='valid'){assert.equal(order[1],rate);assert.ok(order.includes('filter-ready'));}else{assert.ok(order.includes('filter-error'));assert.ok(!order.includes('filter-ready'));assert.equal(p.filter,null);}
});

for(const rate of [44100,48000,96000])test(`resonance calibration and settled response ${rate}`,async()=>{
 for(const resonance of [.5,1,2])for(const cutoff of [1000,5000]){
  const x=await instantiateFilter(binary);x.exports.setSampleRate(rate);x.exports.setCutoff(cutoff);x.exports.setResonance(resonance);
  for(let b=0;b<1000;b++)x.exports.filter();
  const fc=Math.min(x.exports.getSmoothedCutoff()/rate,.48),expected=2*resonance*(-2.5*fc*fc+1.2*fc+.9968);
  near(x.exports.getResonanceCoefficient(),expected,.00001);
  for(const hz of [500,1000,4000]){
   const actual=await response(rate,cutoff,hz,resonance),model=referenceResponse(rate,cutoff,hz,resonance);
   measurements.responses.push({rate,cutoff,hz,resonance,...actual,modelDb:model.gainDb,modelPhase:model.phase});
   near(actual.gainDb,model.gainDb,.02);near(Math.atan2(Math.sin(actual.phase-model.phase),Math.cos(actual.phase-model.phase)),0,.02);
  }
 }
});

for(const rate of [44100,48000,96000])test(`long resonant tail and rapid parameter edits ${rate}`,async()=>{
 const {exports:e,input,output}=await instantiateFilter(binary);e.setSampleRate(rate);e.setCutoff(50);e.setResonance(2);
 const tailPeaks=[];let peak=0;
 for(let b=0;b<Math.ceil(30*rate/128);b++){
  if(b<rate/128){input.fill(.1);if(b%16===0){e.setCutoff(b%32?20:100000);e.setResonance(b%32?0:2);}}else{input.fill(0);if(b===Math.ceil(rate/128)){e.setCutoff(1000);e.setResonance(2);}}
  e.filter();for(const v of output){assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));}
  if(b%Math.ceil(rate/128)===0){tailPeaks.push(peak);peak=0;}
 }
 assert.ok(tailPeaks.every(v=>v<200000));measurements.stress.push({rate,regime:'30-second rapid edits then resonant tail',tailPeaks});
});

test('historical basic bytes cannot register the retained implementation',async()=>{
 const names=[];vm.runInNewContext(await readFile(new URL('./fixtures/historical-huovilainen-basic.txt',import.meta.url),'utf8'),{AudioWorkletProcessor:class{},registerProcessor:name=>names.push(name)});
 assert.deepEqual(names,['huovilainen-worklet-processor']);assert.ok(!names.includes('huovilainen-worklet-processor-optimized'));
});

for(const rate of [44100,48000,96000])test(`actual-rate resonance smoothing progression ${rate}`,async()=>{
 const {exports:e}=await instantiateFilter(binary);e.setSampleRate(rate);e.setResonance(1);
 const fc=1000/rate,acr=-2.5*fc*fc+1.2*fc+.9968;
 const alpha=rate===44100?Math.fround(.1):Math.fround(1-Math.pow(1-Math.fround(.1),44100/rate));
 let expected=Math.fround(.1);
 for(let block=0;block<Math.ceil(.1*rate/128);block++){
  expected=Math.fround(expected+Math.fround(Math.fround(1-expected)*alpha));e.filter();
  near(e.getResonanceCoefficient()/(2*acr),expected,.000001);
 }
});
for(const rate of [48000,96000])test(`normalized cutoff clamp above reference rate ${rate}`,async()=>{
 const {exports:e}=await instantiateFilter(binary);e.setSampleRate(rate);e.setCutoff(rate*2);
 for(let b=0;b<1000;b++)e.filter();
 const fc=.48,fcr=1.2*fc**3+.3*fc**2-.4*fc+.9988;
 const expected=(1-Math.exp(-2*Math.fround(3.14159265359)*(fc*.5)*fcr))/.000025;
 near(e.getTune(),expected,.000001);
 assert.ok(e.getSmoothedCutoff()>rate*.48);
});
