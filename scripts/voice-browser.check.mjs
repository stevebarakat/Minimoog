// Manual native Web Audio checks. See docs/persistent-oscillators.md.
import fs from 'node:fs';
const targets = await (await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.enable');
await send('Page.navigate',{url:process.env.VOICE_APP_URL ?? 'http://localhost:5173/'});
await new Promise(r=>setTimeout(r,1500));
const browserRun=async()=>{
 const {LinearAutomation}=await import('/src/utils/linearAutomation.ts');
 const React=(await import('/node_modules/.vite/deps/react.js')).default;
 const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
 const factoryText=await(await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
 const storeUrl=factoryText.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];
 const {useSynthStore}=await import(storeUrl);
 const {useOscillatorFactory}=await import('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
 const {createBaseOscillator}=await import('/src/components/OscillatorBank/audio/baseOscillator.ts');
 const {useEnvelopes}=await import('/src/components/Minimoog/hooks/useEnvelopes.ts');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const assert=(condition,message)=>{if(!condition)throw new Error(message);};
 const result={userAgent:navigator.userAgent,offline:[],voices:[]};
 for(const rate of [44100,48000,96000])for(const native of [true,false]){
  const ctx=new OfflineAudioContext(1,rate,rate); const source=ctx.createConstantSource(); const gain=ctx.createGain();
  gain.gain.setValueAtTime(0,0);source.connect(gain).connect(ctx.destination);source.start();
  if(!native)Object.defineProperty(gain.gain,'cancelAndHoldAtTime',{value:undefined});
  const a=new LinearAutomation(gain.gain,0,0);a.ramp(1,.5);a.hold(.25);a.ramp(0,.75);
  const buffer=await ctx.startRendering();const samples=buffer.getChannelData(0);
  const observed=[.125,.25,.5,.75,.9].map(t=>samples[Math.round(t*rate)]);
  const expected=[.125,.25,.5,.75,.9].map(t=>{const x=Math.round(t*rate)/rate;return x<=.25?2*x:Math.max(0,.75-x);});
  observed.forEach((v,i)=>assert(Math.abs(v-expected[i])<1e-6,`native samples ${rate} ${native}: ${observed}`));
  result.offline.push({rate,nativeHold:native,observed});
 }
 for(const rate of [44100,48000,96000]){
  useSynthStore.setState({masterTune:0,pitchWheel:50,glideOn:true,glideTime:.1,loudnessAttack:0,loudnessDecay:2.5,loudnessSustain:8,decaySwitchOn:true,osc3Control:true,
    oscillator1:{...useSynthStore.getState().oscillator1,enabled:true,volume:5,waveform:'sawtooth',frequency:0,range:'8'},
    oscillator2:{...useSynthStore.getState().oscillator2,enabled:true,volume:5,waveform:'sawtooth',frequency:0,range:'8'},
    oscillator3:{...useSynthStore.getState().oscillator3,enabled:true,volume:5,waveform:'triangle',frequency:0,range:'8'}});
  const ctx=new AudioContext({sampleRate:rate});await ctx.resume();
  const waitAudio=async(ms)=>{const deadline=ctx.currentTime+ms/1000+256/rate;const timeout=performance.now()+10000;while(ctx.currentTime<deadline){if(performance.now()>timeout)throw new Error('audio clock stalled');await wait(5);}};
  let createdOsc=0,createdGain=0,connects=0,disconnects=0,starts=0,stops=0;const live=new Set();const edges=new Map();
  function track(node,osc){
   edges.set(node,new Set());
   const connect=node.connect.bind(node),disconnect=node.disconnect.bind(node);
   node.connect=(target,...rest)=>{connects++;edges.get(node).add(target);return connect(target,...rest);};
   node.disconnect=(...args)=>{disconnects++;edges.get(node).clear();return disconnect(...args);};
   if(osc){const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{starts++;live.add(node);return start(...args);};node.stop=(...args)=>{stops++;live.delete(node);return stop(...args);};}
   return node;
  }
  const osc=ctx.createOscillator.bind(ctx),gain=ctx.createGain.bind(ctx);
  ctx.createOscillator=()=>{createdOsc++;return track(osc(),true);};ctx.createGain=()=>{createdGain++;return track(gain(),false);};
  const mixer=ctx.createGain(),vca=ctx.createGain();vca.gain.setValueAtTime(0,ctx.currentTime);
  const meter=ctx.createAnalyser();meter.fftSize=512;mixer.connect(vca).connect(meter);
  // No connection to hardware output: samples are metered, not listened to.
  const silent=ctx.createGain();silent.gain.value=0;meter.connect(silent).connect(ctx.destination);
  const data=new Float32Array(512);const rms=()=>{meter.getFloatTimeDomainData(data);return Math.sqrt(data.reduce((s,v)=>s+v*v,0)/data.length);};
  const div=document.body.appendChild(document.createElement('div'));const root=createRoot(div);let h;let ready;
  const initialized=new Promise(r=>ready=r);
  function Harness(){
    const config=key=>({oscillatorKey:key,detuneCents:0,volumeBoost:1,createOscillator:(p,m)=>createBaseOscillator(p,()=>{throw new Error('custom wave');},m)});
    const a=useOscillatorFactory(ctx,mixer,config('oscillator1')),b=useOscillatorFactory(ctx,mixer,config('oscillator2')),c=useOscillatorFactory(ctx,mixer,config('oscillator3'));
    const synth=useEnvelopes({audioContext:ctx,loudnessEnvelopeGain:vca,osc1:a,osc2:b,osc3:c,filterNode:null,filterEnvelope:null});
    React.useEffect(()=>{h={a,b,c,synth};ready();});return null;
  }
  root.render(React.createElement(React.StrictMode,null,React.createElement(Harness)));await initialized;await waitAudio(50);
  assert(live.size===3,'exactly three live initialized sources');assert(rms()===0,'idle silence');
  window.voiceSchedule=[];const f=h.a.getNode().frequency;for(const method of ['setValueAtTime','linearRampToValueAtTime']){const original=f[method].bind(f);f[method]=(...args)=>{window.voiceSchedule.push([method,...args,ctx.currentTime]);return original(...args);};}h.synth.noteOn('A4','pointer');await waitAudio(350);const held=rms();assert(held>0,'held signal');
  h.synth.noteOn('B4','midi');await waitAudio(40);h.synth.noteOff('B4','midi');await waitAudio(40);
  const pitch=h.a.getNode().frequency.value;assert(Math.abs(pitch-220)<1e-4,`A4 handback: ${pitch} state ${JSON.stringify({now:ctx.currentTime,master:useSynthStore.getState().masterTune,bend:useSynthStore.getState().pitchWheel,glide:useSynthStore.getState().glideTime,osc:useSynthStore.getState().oscillator1,notes:window.voiceSchedule})}`);
  h.synth.noteOff('A4','pointer');await waitAudio(50);const tail=rms();assert(tail>0,'audible signal during release');await waitAudio(350);const ended=rms();assert(ended===0,'zero after release');
  const before={createdOsc,createdGain,connects,disconnects,starts,stops};
  for(let i=0;i<100;i++){h.synth.triggerAttack(i%2?'A4':'B4');h.synth.triggerRelease();}
  const after={createdOsc,createdGain,connects,disconnects,starts,stops};assert(JSON.stringify(before)===JSON.stringify(after),'flat graph over 100 notes');
  h.synth.triggerAttack('A4');await waitAudio(80);h.synth.triggerRelease();await waitAudio(5);h.synth.triggerAttack('B4');await waitAudio(350);assert(rms()>0,'retrigger survives old release deadline');h.synth.triggerRelease();await waitAudio(350);
  await ctx.suspend();h.synth.triggerRelease();await ctx.resume();await waitAudio(100);assert(rms()===0,'released suspended gate stays zero');assert(live.size===3,'power-cycle sources');
  root.unmount();assert(live.size===0,'no live sources after unmount');
  assert([...edges].filter(([n])=>n!==mixer&&n!==vca&&n!==silent).every(([,e])=>e.size===0),'no retained voice edges');
  await ctx.close();div.remove();result.voices.push({requestedRate:rate,actualRate:ctx.sampleRate,heldRms:held,releaseRms:tail,endedRms:ended,handbackHz:pitch,before,after,liveAfterTeardown:live.size});
 }
 return result;
};
const response=await send('Runtime.evaluate',{expression:`(${browserRun.toString()})()`,awaitPromise:true,returnByValue:true});
fs.writeFileSync(process.argv[2] ?? '/tmp/minimoog-voice-browser-result.json',JSON.stringify(response,null,2));
console.log(JSON.stringify(response,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();
if(response.exceptionDetails)process.exitCode=1;
