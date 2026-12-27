import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { instantiateFilter, readFilterBinary, filterDirectory } from './filter-test-helpers.mjs';
const binary = process.env.COMPOSER_BINARY ? await fs.readFile(process.env.COMPOSER_BINARY) : await readFilterBinary();
const near = (a,b,epsilon=0.001) => assert.ok(Math.abs(a-b)<epsilon, `${a} vs ${b}`);

function attack(e) {
  e.setCutoff(1000); e.setEnvelopeDecayTime(.2); e.setEnvelopeSustainLevel(.25);
  e.setEnvelopeAttack(1000,2000,.1);
}

test('normalized contour has continuous attack/decay, current-value retrigger/release and eventual idle', async () => {
  const {exports:e}=await instantiateFilter(binary);attack(e);
  e.updateEnvelope(.05);near(e.getContourValue(),.5);near(e.getEffectiveCutoff(),2500);
  e.updateEnvelope(.1);near(e.getContourValue(),1);near(e.getEffectiveCutoff(),4000);
  e.updateEnvelope(.10001);near(e.getContourValue(),.9999625);
  e.updateEnvelope(.2);near(e.getContourValue(),.625);
  e.setEnvelopeAttack(1000,2000,.1);near(e.getContourValue(),.625);
  e.updateEnvelope(.25);near(e.getContourValue(),.8125);
  e.setEnvelopeRelease(1000,.2);e.updateEnvelope(.35);near(e.getContourValue(),.40625);
  e.updateEnvelope(.451);near(e.getContourValue(),0);assert.equal(e.getEnvelopePhase(),0);
  e.setCutoff(700);near(e.getEffectiveCutoff(),700);
});

test('parameter edits and modulation preserve contour progress; legacy overrides cannot become final writers', async () => {
  const {exports:e}=await instantiateFilter(binary);attack(e);e.updateEnvelope(.05);
  e.setEnvelopeActive(0);near(e.getContourValue(),.5);
  e.setEnvelopeCutoff(1200);near(e.getEffectiveCutoff(),3000);
  e.setFilterModulation(1,.2,50);near(e.getEffectiveCutoff(),3180);
  e.updateEnvelope(.1);near(e.getContourValue(),1);near(e.getEffectiveCutoff(),4980);
  e.setFilterModulation(0,1,100);near(e.getEffectiveCutoff(),4800);
  e.setFilterModulation(1,Infinity,NaN);near(e.getEffectiveCutoff(),4800);
});

for(const octave of [-3,-1.5,-1,0,1/12,7/12,1,2,4])for(const weight of [0,1,2,3])test(`owned-note tracking and edits: octave ${octave} switches ${weight}`,async()=>{
 const {exports:e}=await instantiateFilter(binary);
 e.setFilterControls(-2,weight&1,weight&2,5);e.setKeyboardOctaves(octave);
 function expected(knob,oct){let b=10*Math.exp(((knob+5)/10)**.6*Math.log(3200));let k=oct*((weight&1?1/3:0)+(weight&2?2/3:0));k*=1+Math.abs(k)*.25;if(Math.abs(oct)>1)k*=1.3;if(k)b=Math.max(10,Math.min(32000,b*2**(Math.sign(k)*Math.abs(k)**.4)*(1+Math.abs(k)*.4)*(b>100&&b<8000?1.5:1)));return b;}
 near(e.getEffectiveCutoff(),expected(-2,octave),.07);
 e.setEnvelopeAttack(1000,2000,.1);e.updateEnvelope(.05);
 e.setFilterControls(-1,weight&1,weight&2,5);
 near(e.getContourValue(),.5);
 const ratio=1+8*Math.sqrt(.5);near(e.getEffectiveCutoff(),expected(-1,octave)*(1+ratio*.5),.15);
 e.setEnvelopeRelease(1000,.2);e.updateEnvelope(.15);near(e.getContourValue(),.25);
 near(e.getEffectiveCutoff(),expected(-1,octave)*(1+ratio*.25),.15);
 e.updateEnvelope(.251);near(e.getEffectiveCutoff(),expected(-1,0),.07);
});

async function render(rate,{modulation=false,wheel=0,contour=true,release=true}={}) {
 const {exports:e,input,output}=await instantiateFilter(binary);e.setCutoff(1000);e.setResonance(0);
 e.setEnvelopeDecayTime(.12);e.setEnvelopeSustainLevel(.4);
 const audio=[],states=[];
 for(let block=0;block*128/rate<.85;block++){
  const time=block*128/rate;e.updateEnvelope(time);
  if(block===0&&contour)e.setEnvelopeAttack(1000,1800,.12);
  if(release && time>=.5 && (block-1)*128/rate<.5)e.setEnvelopeRelease(1000,.2);
  e.setFilterModulation?.(modulation,.2+Math.sin(time*2*Math.PI*7)*.15,wheel);
  for(let i=0;i<128;i++){const n=block*128+i;input[i]=.2*Math.sin(n*2*Math.PI*400/rate)+.2*Math.sin(n*2*Math.PI*3000/rate);}
  e.filter();assert.ok(output.every(Number.isFinite));audio.push(...output);
  states.push({time,value:e.getContourValue?.(),phase:e.getEnvelopePhase?.()});
 }
 return {audio,states};
}
const rms=a=>Math.sqrt(a.reduce((n,x)=>n+x*x,0)/a.length);
for(const rate of [44100,48000,96000]) {
 test(`rendered contour + modulation, zero-wheel equivalence, all phases and idle at ${rate}`,async()=>{
  const plain=await render(rate),zero=await render(rate,{modulation:true}),both=await render(rate,{modulation:true,wheel:50}),modOnly=await render(rate,{modulation:true,wheel:50,contour:false});
  assert.deepEqual(zero.audio,plain.audio);
  for(const [a,b] of [[.03,.09],[.15,.21],[.32,.45],[.54,.64]]){
   const win=x=>x.audio.slice(Math.ceil(a*rate),Math.floor(b*rate));
   const diff=(x,y)=>rms(win(x).map((v,i)=>v-win(y)[i]));
   assert.ok(rms(win(both))>.01,'sounding precondition');
   assert.ok(diff(both,plain)>.001,'modulation remains audible during contour');
   assert.ok(diff(both,modOnly)>.001,'contour remains audible during modulation');
  }
  assert.equal(both.states.at(-1).phase,0);
  const peak=plain.states.find(s=>s.time>=.12);near(peak.value,1-(peak.time-.12)/.12*.6,.001);
  const tail=plain.states.find(s=>s.time>=.6);near(tail.value,.4*(1-(tail.time-Math.ceil(.5*rate/128)*128/rate)/.2),.001);
 });
 test(`historical rendered release must continue moving to base at ${rate}`,async()=>{
  const released=await render(rate),held=await render(rate,{release:false});
  const from=Math.round(.75*rate),difference=rms(released.audio.slice(from).map((x,i)=>x-held.audio[from+i]));
  assert.ok(difference>.005,`released and held audio must differ: ${difference}`);
 });
}

for(const filename of ['huovilainen-worklet-processor.js','huovilainen-worklet-processor-optimized.js'])for(const rate of [44100,48000,96000])test(`real processor clock and supported protocols ${filename} at ${rate}`,async()=>{
 let Processor,exports;
 const context=vm.createContext({sampleRate:rate,ArrayBuffer,Float32Array,console,WebAssembly:{...WebAssembly,Memory:WebAssembly.Memory,Table:WebAssembly.Table,Global:WebAssembly.Global,instantiate:async(...args)=>{const result=await WebAssembly.instantiate(...args);exports=result.instance.exports;return result;}},AudioWorkletProcessor:class{constructor(){this.port={postMessage(){}};}},registerProcessor:(_,p)=>Processor=p});
 vm.runInContext(await fs.readFile(`${filterDirectory}/${filename}`,'utf8'),context);
 const p=new Processor();p.port.onmessage({data:binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength)});
 for(let n=0;!p.filter&&n<100;n++)await new Promise(r=>setTimeout(r,5));assert.ok(p.filter);
 const send=data=>p.port.onmessage({data});
 send({type:'parameter-update',parameter:'filterControls',value:{cutoff:-2,keyboardControl1:true,keyboardControl2:true,contour:5}});
 send({envelopeAttack:{startCutoff:1000,peakCutoff:2000,attackTime:.2,decayTime:.2,sustainLevel:.5},noteOctaves:1});
 send({setEnvelopeActive:false});
 const input=new Float32Array(128).fill(.1),output=new Float32Array(128);
 for(let block=0;block<Math.ceil(.1*rate/128);block++)p.process([[input]],[[output]],{});
 near(exports.getContourValue(),(p.frameCount-128)/rate/.2,.0001);
 send({type:'parameter-update',parameter:'filterModulation',value:{enabled:true,signal:.5,wheel:50}});
 const held=exports.getContourValue();send({setEnvelopeCutoff:500});near(exports.getContourValue(),held);
 send({envelopeRelease:{targetCutoff:500,releaseTime:.2}});
 for(let n=0;n<Math.ceil(.3*rate/128);n++)p.process([[input]],[[output]],{});
 assert.equal(exports.getEnvelopePhase(),0);assert.ok(output.every(Number.isFinite));
 send({type:'cleanup'});
});

test('static coupling, squared wheel, internal modulation bounds and contour peak boost remain independent',async()=>{
 const {exports:e}=await instantiateFilter(binary);
 e.setFilterControls(-2,0,0,5);const base=e.getEffectiveCutoff();
 e.setKeyboardOctaves(0);e.setEnvelopeAttack(base,base*2,.1);e.updateEnvelope(.1);
 const excursion=base*(1+8*Math.sqrt(.5))*e.getContourValue();
 near(e.getEffectiveCutoff(),base+excursion,.01);
 for(const wheel of [0,25,50,100])for(const signal of [-1,.25,1]){
  e.setFilterModulation(1,signal,wheel);
  const raw=signal*base*3*(wheel/100)**2*(.01+.5*19.99);
  const m=wheel?Math.max(20,Math.min(20000,base+raw))-base:0;
  near(e.getEffectiveCutoff(),base+excursion+m,.02);
  near(e.getContourValue(),1);
 }
 e.setFilterControls(5,0,0,10);e.setFilterModulation(1,1,100);
 assert.ok(e.getEffectiveCutoff()>20000,'no new global 20 kHz contour limit');
 const before=e.getEffectiveCutoff();e.setCutoff(NaN);near(e.getEffectiveCutoff(),before,.01);
});
