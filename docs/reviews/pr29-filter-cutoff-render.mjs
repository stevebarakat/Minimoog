import fs from 'node:fs/promises';
import vm from 'node:vm';
const root=new URL('../../',import.meta.url).pathname;
const binary=await fs.readFile(root+'/public/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm');
const code=await fs.readFile(root+'/public/audio/moog-filters/huovilainen/huovilainen-worklet-processor-optimized.js','utf8');
const captures=JSON.parse(await fs.readFile(new URL('./pr29-filter-cutoff-evidence.json',import.meta.url),'utf8')).nativeMessageCaptures;
async function render(capture, variant){
 let Processor;
 const context=vm.createContext({WebAssembly,ArrayBuffer,Float32Array,console,sampleRate:capture.rate,
 AudioWorkletProcessor:class{constructor(){this.port={postMessage(){}};}},registerProcessor:(_,p)=>Processor=p});
 vm.runInContext(code,context);
 const p=new Processor();p.port.onmessage({data:binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength)});
 for(let i=0;!p.filter&&i<100;i++)await new Promise(r=>setTimeout(r,5));
 if(!p.filter)throw Error('WASM not ready');
 const attack=capture.attack,base=attack.envelopeAttack.startCutoff;
 p.port.onmessage({data:{cutOff:base}});p.port.onmessage({data:{resonance:0}});
 const events=capture.messages.filter(m=>!(variant==='no-attack'&&m.envelopeAttack)&&!(variant==='no-reset'&&m.setEnvelopeActive===false))
 .map(m=>({time:.1+m.at-attack.at+(variant==='historical-delay'&&m.envelopeAttack?.attackTime!==undefined?.2:0),message:m})).sort((a,b)=>a.time-b.time);
 const samples=[],input=new Float32Array(128),output=new Float32Array(128);let event=0;
 for(let frame=0;frame*128/capture.rate<.8;frame++){
  const t=frame*128/capture.rate;
  while(event<events.length&&events[event].time<=t)p.port.onmessage({data:events[event++].message});
  for(let i=0;i<128;i++){const n=frame*128+i;input[i]=.3*Math.sin(2*Math.PI*400*n/capture.rate)+.2*Math.sin(2*Math.PI*6000*n/capture.rate);}
  p.process([[input]],[[output]],{});samples.push(...output);
 }
 if(samples.some(x=>!Number.isFinite(x)))throw Error('Nonfinite rendered output');
 return samples;
}
const rms=a=>Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length),results=[];
for(const c of captures){
 const data=Object.fromEntries(await Promise.all(['actual','no-attack','no-reset','historical-delay'].map(async v=>[v,await render(c,v)])));
 const win=a=>a.slice(Math.round(.5*c.rate),Math.round(.7*c.rate));
 const reference=win(data['no-attack']);
 results.push({rate:c.rate,attackToResetMs:c.deltaMs,window:[.5,.7],rms:Object.fromEntries(Object.entries(data).map(([v,a])=>[v,rms(win(a))])),differenceFromNoAttack:Object.fromEntries(Object.entries(data).map(([v,a])=>[v,rms(win(a).map((x,i)=>x-reference[i]))]))});
}
console.log(JSON.stringify(results,null,2));
