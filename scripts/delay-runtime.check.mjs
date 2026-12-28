import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const filename=process.env.DELAY_PROCESSOR??'public/audio/audio-processors/delay-processor.js';
const code=await fs.readFile(filename,'utf8'),historical=await fs.readFile(new URL('./fixtures/historical-delay-processor.txt',import.meta.url),'utf8');
function create(rate,source=code,options={}){let P;vm.runInNewContext(source,{AudioWorkletProcessor:class{},Float32Array,sampleRate:rate,registerProcessor:(name,p)=>{assert.equal(name,'delay-processor');P=p;}});return new P(options);}
const params=(seconds,feedback=0,enabled=1)=>({delayTime:[seconds],feedback:[feedback],wetLevel:[1],dryLevel:[0],enabled:[enabled]});
function block(p,parameters,input=new Float32Array(128)){
 const output=new Float32Array(input.length);assert.equal(p.process([[input]],[[output]],parameters),true);assert.ok(output.every(Number.isFinite),'finite delay output');assert.ok(Number.isInteger(p.readIndex)&&p.readIndex>=0&&p.readIndex<p.bufferSize,'read index in ring');assert.ok(p.writeIndex>=0&&p.writeIndex<p.bufferSize);return output;
}
for(const rate of [44100,48000,96000]){
 for(const seconds of [.001,.100013,1,1.9,2])for(const feedback of [0,.3,.95])test(`delay echoes at ${rate} Hz, ${seconds}s, feedback ${feedback}`,()=>{
  const p=create(rate),tap=Math.floor(seconds*rate),parameters=params(seconds,feedback);assert.equal(p.bufferSize,Math.ceil(rate*2));
  const total=tap*4+1;let echoes=0;
  for(let n=0;n<total;n+=128){const input=new Float32Array(128);if(n===0)input[0]=1;const output=block(p,parameters,input);for(let i=0;i<output.length;i++){const frame=n+i;if(frame>=total)continue;if(frame>=tap&&frame<=tap*4&&frame%tap===0){const expected=feedback**(frame/tap-1);assert.ok(Math.abs(output[i]-expected)<2e-7,`echo amplitude at ${frame}: ${output[i]} vs ${expected}`);echoes++;}else assert.equal(output[i],0,`no premature/extra echo ${frame}`);}}
  assert.equal(echoes,4);
 });
 test(`warm head and immediate edits at ${rate}`,()=>{
  const p=create(rate);for(let n=0;n<rate*5;n+=128)block(p,params(.1));
  for(const seconds of [2,.001,.100013,1.9]){const write=p.writeIndex;block(p,params(seconds));const expected=((write-Math.floor(seconds*rate))%p.bufferSize+p.bufferSize)%p.bufferSize;assert.equal(p.readIndex,(expected+128)%p.bufferSize);assert.equal(p.delayTime,seconds);}
 });
 test(`invalid time retains head/history and valid recovery at ${rate}`,()=>{
  const a=create(rate),b=create(rate);const input=new Float32Array(128).fill(.2);block(a,params(.1,.3),input);block(b,params(.1,.3),input);
  for(const bad of [NaN,Infinity,-Infinity,-1,0,.0009,2.0001,1e300]){assert.deepEqual(block(a,params(bad,.3)),block(b,params(.1,.3)));assert.equal(a.delayTime,.1);}
  for(let n=0;n<rate*.5;n+=128)assert.deepEqual(block(a,params(.1,.3)),block(b,params(.1,.3)),"retained echo/history beyond first tap");
  assert.deepEqual(block(a,params(2,.3)),block(b,params(2,.3)));assert.equal(a.delayTime,2);
  for(const bad of [NaN,Infinity,0,3])assert.equal(create(rate,code,{delayTime:bad}).delayTime,.1);
 });
 test(`internal bypass freezes but input muting drains at ${rate}`,()=>{
  const p=create(rate);block(p,params(.1,.3),new Float32Array(128).fill(.2));const before=p.delayBuffer.slice(),write=p.writeIndex,read=p.readIndex;
  const input=new Float32Array(128).fill(.7);assert.deepEqual(block(p,params(.1,.3,0),input),input);assert.equal(p.writeIndex,write);assert.equal(p.readIndex,read);assert.deepEqual(p.delayBuffer,before);
  block(p,params(.1,.3,1));assert.notEqual(p.writeIndex,write);for(let n=0;n<p.bufferSize;n+=128)block(p,params(.1,.3,1));assert.notDeepEqual(p.delayBuffer,before);
  const replacement=create(rate);assert.ok(replacement.delayBuffer.every(x=>x===0));assert.equal(replacement.writeIndex,0);
 });
}
test('valid 44.1k behavior is sample-identical to historical main',()=>{
 const a=create(44100),b=create(44100,historical);let seed=27;
 for(let n=0;n<4000;n++){const input=Float32Array.from({length:128},()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32-.5;});const parameters=params([.001,.100013,1.9,2][Math.floor(n/1000)],.3,n%97!==0?1:0);assert.deepEqual(block(a,parameters,input),block(b,parameters,input));}
});

for(const rate of [44100,48000,96000])for(const [dry,wet]of [[1,0],[0,1],[.25,.75],[.4,.8]])test(`dry/wet mixing ${rate} ${dry}/${wet}`,()=>{
 const p=create(rate),tap=Math.floor(.001*rate),parameters={...params(.001),dryLevel:[dry],wetLevel:[wet]};
 for(let n=0;n<tap+128;n+=128){const input=new Float32Array(128);if(n===0)input[0]=1;const out=block(p,parameters,input);for(let i=0;i<128;i++){const f=n+i,expected=(f===0?dry:0)+(f===tap?wet:0);assert.ok(Math.abs(out[i]-expected)<2e-7,`mixed sample ${f}: ${out[i]} vs ${expected}`);}}
});
