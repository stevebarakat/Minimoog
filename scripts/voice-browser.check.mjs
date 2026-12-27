// Manual native Web Audio checks. See docs/persistent-oscillators.md.
import fs from 'node:fs';
const targets = await (await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
const watchdog=setTimeout(()=>{console.error('Native validation timed out (check for a Vite page reload)');ws.close();process.exitCode=1;},120000);watchdog.unref();
let id=0; const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.enable');
await send('Page.navigate',{url:process.env.VOICE_APP_URL ?? 'http://localhost:5173/'});
await new Promise(r=>setTimeout(r,1500));
const browserRun=async()=>{
 const {LinearAutomation}=await import('/src/utils/linearAutomation.ts');
 const factoryText=await(await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
 const reactUrl=factoryText.match(/from ["']([^"']*deps\/react\.js[^"']*)["']/)[1];
 const React=(await import(reactUrl)).default; const {createRoot}=(await import(reactUrl.replace('react.js','react-dom_client.js'))).default;
 const storeUrl=factoryText.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];
 const {useSynthStore}=await import(storeUrl);
 const {useOscillatorFactory}=await import('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
 const {createBaseOscillator}=await import('/src/components/OscillatorBank/audio/baseOscillator.ts');
 const {useEnvelopes}=await import('/src/components/Minimoog/hooks/useEnvelopes.ts');
 const {useModulationManager}=await import('/src/components/Minimoog/hooks/useModulationManager.ts');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const assert=(condition,message)=>{if(!condition)throw new Error(message);};
 const result={userAgent:navigator.userAgent,offline:[],voices:[],pitch:[],osc3Activation:[],frequencyModes:[]};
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
 // Render the actual frequency owner's automation as DC, so bridge shape and
 // deadline fidelity are measured per sample, independently of waveform pitch.
 const {VoiceFrequency}=await import('/src/components/OscillatorBank/audio/voiceFrequency.ts');
 for(const rate of [44100,48000,96000])for(const native of [true,false])for(const near of [false,true]){
  const ctx=new OfflineAudioContext(2,Math.ceil(rate*1.6),rate),merge=ctx.createChannelMerger(2);
  merge.connect(ctx.destination);
  const sources=[ctx.createConstantSource(),ctx.createConstantSource()];
  const owners=sources.map((source,i)=>{source.offset.value=440;if(!native)Object.defineProperty(source.offset,'cancelAndHoldAtTime',{value:undefined});source.connect(merge,0,i);source.start();return new VoiceFrequency(source.offset,ctx,()=>1);});
  owners.forEach(owner=>owner.setNote(440,.005));owners[0].setControls(1,660);
  const events=[];let deadline;
  const at=async(time,run)=>{await ctx.suspend(time);events.push({time:ctx.currentTime});run(ctx.currentTime);await ctx.resume();};
  const first=at(.25,()=>owners.forEach(owner=>owner.setNote(880,1)));
  const second=at(.5,now=>{deadline=near ? .901 : now+.75;owners.forEach(owner=>owner.setNote(220,deadline-now));});
  const third=at(.75,()=>{owners[0].setControls(2,1320);owners[1].setTuning(2);});
  let rejoin;
  const fourth=at(.9,now=>{rejoin=now;owners[0].setControls(2,null);});
  const rendered=ctx.startRendering();await Promise.all([first,second,third,fourth]);
  const buffer=await rendered,a=buffer.getChannelData(0),b=buffer.getChannelData(1);
  const sample=time=>a[Math.ceil(time*rate)],epsilon=.0002;
  assert(ctx.sampleRate===rate,'Actual offline rate');
  assert(Math.abs(sample(.1)-660)<epsilon&&Math.abs(sample(.6)-660)<epsilon,'Fixed pitch survives note and handback');
  assert(Math.abs(sample(.8)-1320)<epsilon,'Wide fixed target edits do not use tracked tuning twice');
  const end=deadline>rejoin?Math.min(rejoin+.003,deadline):rejoin+.003;
  const startFrame=Math.round(rejoin*rate),endFrame=Math.ceil(end*rate);
  const from=a[startFrame],target=b[endFrame];
  assert(Math.abs(from-1320)<epsilon,'Mode switch starts at the scheduled fixed pitch');
  let maxBridgeError=0,maxTrackedError=0;
  for(let i=startFrame;i<endFrame;i++){
   const predicted=from+(target-from)*(i-startFrame)/(endFrame-startFrame);
   // Endpoint rounding is at most one sample of the bridge's Hz slope.
   maxBridgeError=Math.max(maxBridgeError,Math.abs(a[i]-predicted));
  }
  const bridgeBound=Math.abs(target-from)/Math.max(1,endFrame-startFrame)+epsilon;
  for(let i=endFrame+1;i<a.length;i++)maxTrackedError=Math.max(maxTrackedError,Math.abs(a[i]-b[i]));
  assert(maxBridgeError<=bridgeBound,'Continuous native mode bridge: '+JSON.stringify({rate,native,near,maxBridgeError,bridgeBound}));
  assert(maxTrackedError<epsilon,'Hidden glide rejoins reference without extending its deadline: '+maxTrackedError);
  result.frequencyModes.push({rate,actualRate:ctx.sampleRate,nativeHold:native,nearDeadline:near,events,rejoin,deadline,bridgeEnd:end,maxBridgeError,bridgeBound,maxTrackedError});
 }
 for(const rate of [44100,48000,96000]){
  useSynthStore.setState({masterTune:0,pitchWheel:50,oscillatorModulationOn:false,modWheel:0,glideOn:true,glideTime:.1,loudnessAttack:0,loudnessDecay:2.5,loudnessSustain:8,decaySwitchOn:true,osc3Control:true,
    oscillator1:{...useSynthStore.getState().oscillator1,enabled:true,volume:5,waveform:'sawtooth',frequency:0,range:'8'},
    oscillator2:{...useSynthStore.getState().oscillator2,enabled:true,volume:5,waveform:'sawtooth',frequency:0,range:'8'},
    oscillator3:{...useSynthStore.getState().oscillator3,enabled:true,volume:5,waveform:'triangle',frequency:0,range:'8'}});
  const ctx=new AudioContext({sampleRate:rate});await ctx.resume();
  const waitAudio=async(ms)=>{const deadline=ctx.currentTime+ms/1000+256/rate;const timeout=performance.now()+10000;while(ctx.currentTime<deadline){if(performance.now()>timeout)throw new Error('audio clock stalled');await wait(5);}};
  let createdOsc=0,createdGain=0,connects=0,disconnects=0,starts=0,stops=0,createdControls=0,controlStarts=0,controlStops=0;const controls=new Set(),liveControls=new Set();const live=new Set();const edges=new Map();
  function track(node,osc){
   edges.set(node,new Set());
   const connect=node.connect.bind(node),disconnect=node.disconnect.bind(node);
   node.connect=(target,...rest)=>{connects++;edges.get(node).add(target);return connect(target,...rest);};
   node.disconnect=(...args)=>{disconnects++;if(args.length)edges.get(node).delete(args[0]);else edges.get(node).clear();return disconnect(...args);};
   if(osc){const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{starts++;live.add(node);return start(...args);};node.stop=(...args)=>{stops++;live.delete(node);return stop(...args);};}
   return node;
  }
  const osc=ctx.createOscillator.bind(ctx),gain=ctx.createGain.bind(ctx),constant=ctx.createConstantSource.bind(ctx);
  ctx.createConstantSource=()=>{createdControls++;const node=track(constant(),false);controls.add(node);const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{start(...args);controlStarts++;liveControls.add(node);};node.stop=(...args)=>{stop(...args);controlStops++;liveControls.delete(node);};return node;};
  const output=node=>controls.has(node)?(liveControls.has(node)?computed(node.offset):0):node instanceof GainNode?[...edges].filter(([,targets])=>targets.has(node)).reduce((sum,[source])=>sum+output(source),0)*computed(node.gain):0;
  const computed=param=>param.value+[...edges].filter(([,targets])=>targets.has(param)).reduce((sum,[source])=>sum+output(source),0);
  ctx.createOscillator=()=>{createdOsc++;return track(osc(),true);};ctx.createGain=()=>{createdGain++;return track(gain(),false);};
  const mixer=ctx.createGain(),vca=ctx.createGain();vca.gain.setValueAtTime(0,ctx.currentTime);
  const meter=ctx.createAnalyser();meter.fftSize=512;mixer.connect(vca).connect(meter);
  // No connection to hardware output: samples are metered, not listened to.
  const silent=ctx.createGain();silent.gain.value=0;meter.connect(silent).connect(ctx.destination);
  const data=new Float32Array(512);const rms=()=>{meter.getFloatTimeDomainData(data);return Math.sqrt(data.reduce((s,v)=>s+v*v,0)/data.length);};
  const div=document.body.appendChild(document.createElement('div'));const root=createRoot(div);let h;let ready;let renders=0;
  const initialized=new Promise(r=>ready=r);
  function Harness(){
    const manager=useModulationManager(ctx);
    const setSignal=manager.setModSignalFunction;
    React.useEffect(()=>setSignal(()=>1),[setSignal]);
    const config=key=>({oscillatorModulation:manager,oscillatorKey:key,detuneCents:0,volumeBoost:1,createOscillator:(p,m)=>createBaseOscillator(p,()=>{throw new Error('custom wave');},m)});
    const a=useOscillatorFactory(ctx,mixer,config('oscillator1')),b=useOscillatorFactory(ctx,mixer,config('oscillator2')),c=useOscillatorFactory(ctx,mixer,config('oscillator3'));
    const synth=useEnvelopes({audioContext:ctx,loudnessEnvelopeGain:vca,osc1:a,osc2:b,osc3:c,filterNode:null,filterEnvelope:null});
    React.useEffect(()=>{h={a,b,c,synth,render:++renders};ready();});return null;
  }
  root.render(React.createElement(React.StrictMode,null,React.createElement(Harness)));await initialized;await waitAudio(50);
  assert(live.size===3&&liveControls.size===3,'three voice and three control sources');assert(rms()===0,'idle silence');
  window.voiceSchedule=[];const f=h.a.getNode().frequency;for(const method of ['setValueAtTime','linearRampToValueAtTime']){const original=f[method].bind(f);f[method]=(...args)=>{window.voiceSchedule.push([method,...args,ctx.currentTime]);return original(...args);};}h.synth.noteOn('A4','pointer');await waitAudio(350);const held=rms();assert(held>0,'held signal');
  h.synth.noteOn('B4','midi');await waitAudio(40);h.synth.noteOff('B4','midi');await waitAudio(40);
  const pitch=h.a.getNode().frequency.value;assert(Math.abs(pitch-440)<1e-4,`A4 handback: ${pitch} state ${JSON.stringify({now:ctx.currentTime,master:useSynthStore.getState().masterTune,bend:useSynthStore.getState().pitchWheel,glide:useSynthStore.getState().glideTime,osc:useSynthStore.getState().oscillator1,notes:window.voiceSchedule})}`);
  h.synth.noteOff('A4','pointer');await waitAudio(50);const tail=rms();assert(tail>0,'audible signal during release');await waitAudio(350);const ended=rms();assert(ended===0,'zero after release');
  const before={createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops};
  for(let i=0;i<100;i++){h.synth.triggerAttack(i%2?'A4':'B4');h.synth.triggerRelease();}
  const after={createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops};assert(JSON.stringify(before)===JSON.stringify(after),'flat graph over 100 notes');
  h.synth.triggerAttack('A4');await waitAudio(80);h.synth.triggerRelease();await waitAudio(5);h.synth.triggerAttack('B4');await waitAudio(350);assert(rms()>0,'retrigger survives old release deadline');h.synth.triggerRelease();await waitAudio(350);
  await ctx.suspend();h.synth.triggerRelease();await ctx.resume();await waitAudio(100);assert(rms()===0,'released suspended gate stays zero');assert(live.size===3,'power-cycle sources');
  // Measure rendered fundamental pitch, not just either AudioParam. Isolate
  // the first voice and use a triangle for unambiguous zero crossings.
  const patch=async(values)=>{
    const previous=h.render;useSynthStore.setState(values);
    const timeout=performance.now()+5000;
    while(h.render===previous){if(performance.now()>timeout)throw new Error('pitch patch did not render');await wait(5);}
    await waitAudio(32);
  };
  // OSC3 changes from audible fixed pitch to its maintained priority/glide trajectory.
  const reference=ctx.createAnalyser(),joined=ctx.createAnalyser();reference.fftSize=joined.fftSize=4096;
  h.a.getNode().connect(reference);const voice3Gain=[...edges.get(h.c.getNode())][0];voice3Gain.connect(joined);
  reference.connect(silent);joined.connect(silent);
  const tone=m=>{const a=new Float32Array(m.fftSize);m.getFloatTimeDomainData(a);const z=[];for(let i=1;i<a.length;i++)if(a[i-1]<=0&&a[i]>0)z.push(i-1-a[i-1]/(a[i]-a[i-1]));assert(z.length>3,'Activation needs rendered audio');const span=z.at(-1)-z[0];return {midFrame:(z[0]+z.at(-1))/2,hz:(z.length-1)*rate/span,bound:1200*Math.log2(1+2/(span-2))};};
  const writes=[];
  for(const param of [vca.gain,...[h.a,h.b].map(v=>v.getNode().frequency),...[h.a,h.b,h.c].map(v=>v.getNode().detune)])for(const name of ['setValueAtTime','linearRampToValueAtTime','cancelScheduledValues','cancelAndHoldAtTime'])if(param[name]){const fn=param[name].bind(param);param[name]=(...args)=>{writes.push([name,...args]);return fn(...args);};}
  for(const path of ['sustain','overlap','handback']){
    const state=useSynthStore.getState();
    await patch({osc3Control:false,glideOn:false,masterTune:2,pitchWheel:75,oscillatorModulationOn:true,modWheel:50,
      oscillator1:{...state.oscillator1,waveform:'triangle',frequency:0,range:'8'},
      oscillator3:{...state.oscillator3,waveform:'triangle',frequency:-1,range:'4'}});
    h.synth.noteOn('A4','pointer');await waitAudio(150);
    if(path!=='sustain'){await patch({glideOn:true,glideTime:10});h.synth.noteOn('A5','midi');await waitAudio(300);if(path==='handback'){h.synth.noteOff('A5','midi');await waitAudio(300);}}
    assert(voice3Gain.gain.value>0,'OSC3 mixer stays audible with keyboard control off');
    assert(Math.abs(computed(h.c.getNode().detune)-137.5)<1e-5,'Nonzero bend and modulation established');
    const snapshot=JSON.stringify({createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops}),schedule=writes.length;
    await patch({osc3Control:true});
    assert(voice3Gain.gain.value>0,'OSC3 joins immediately');assert(writes.length===schedule,'Mode changes preserve gate, OSC1/2 frequency and every detune schedule');
    assert(JSON.stringify({createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops})===snapshot,'Activation preserves graph and registrations');
    await waitAudio(4096/rate*1000+ctx.baseLatency*1000+128/rate*1000);
    // Freeze both analyser windows at the same render boundary. Their zero
    // crossings can still have different midpoints; bound that difference by
    // the maximum relative slope of this octave / two-second linear glide.
    await ctx.suspend();
    const a=tone(reference),c=tone(joined),error=1200*Math.log2(c.hz/a.hz/(2*2**(-1/12)));
    const bound=a.bound+c.bound+1200*Math.log2(1+.5*Math.abs(c.midFrame-a.midFrame)/rate);
    assert(Math.abs(error)<=bound,'Rendered OSC3 activation follows effective held pitch: '+JSON.stringify({rate,path,a,c,error}));
    result.osc3Activation.push({rate,path,snapshotTime:ctx.currentTime,referenceWindow:a,osc3Window:c,referenceFrequency:computed(h.a.getNode().frequency),osc3Frequency:computed(h.c.getNode().frequency),referenceHz:a.hz,joinedHz:c.hz,errorCents:error,boundCents:bound});
    await ctx.resume();
    h.synth.noteOff('A5','midi');h.synth.noteOff('A4','pointer');await waitAudio(400);
  }
  h.a.getNode().disconnect(reference);voice3Gain.disconnect(joined);reference.disconnect();joined.disconnect();
  const patchState=useSynthStore.getState();
  await patch({osc3Control:true,masterTune:0,glideOn:false,pitchWheel:50,oscillatorModulationOn:false,modWheel:0,
    oscillator1:{...patchState.oscillator1,waveform:'triangle'},
    oscillator2:{...patchState.oscillator2,enabled:false},oscillator3:{...patchState.oscillator3,enabled:false}});
  meter.fftSize=32768;
  const stablePitchGraph={createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops};
  async function measurePitch(label,expected){
    // Fill the entire analyser window after the exact 3/5ms pitch transition.
    await waitAudio(meter.fftSize/rate*1000+5);
    const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);
    const crossings=[];
    for(let i=1;i<samples.length;i++)if(samples[i-1]<=0&&samples[i]>0)crossings.push(i-1-samples[i-1]/(samples[i]-samples[i-1]));
    assert(crossings.length>4,'enough fundamental cycles');
    const span=crossings[crossings.length-1]-crossings[0];
    const measured=(crossings.length-1)*rate/span;
    // Bound two endpoint samples of measurement uncertainty; not timing slack.
    const quantizationBound=2*expected/span;
    assert(Math.abs(measured-expected)<=quantizationBound,`${label} at ${rate}: ${measured}, expected ${expected}`);
    const node=h.a.getNode();const effective=computed(node.frequency)*2**(computed(node.detune)/1200);
    assert(Math.abs(effective-expected)<1e-3,`${label}: effective AudioParam pitch ${effective}`);
    result.pitch.push({rate,label,expectedHz:expected,measuredHz:measured,effectiveHz:effective,quantizationBoundHz:quantizationBound});
  }
  await patch({glideOn:false,oscillatorModulationOn:false,pitchWheel:50,masterTune:0});
  h.synth.triggerAttack('A4');
  for (const [range, hz] of [['32',110],['16',220],['8',440],['4',880],['2',1760]]) {
    await patch({oscillator1:{...useSynthStore.getState().oscillator1,range,frequency:0}});
    await measurePitch(`held footage ${range}`,hz);
  }
  await patch({oscillator1:{...useSynthStore.getState().oscillator1,range:'8'},glideOn:false});
  const b4=440*2**(2/12),modRatio=2**(150/1200);
  h.synth.triggerAttack('A4');
  await patch({oscillatorModulationOn:true,modWheel:100});
  await measurePitch('nonzero modulation',440*modRatio);
  await patch({oscillatorModulationOn:false});
  await measurePitch('modulation switch off',440);
  h.synth.triggerAttack('B4');
  await measurePitch('next note after switch off',b4);
  await patch({oscillatorModulationOn:true,modWheel:100});
  assert(computed(h.a.getNode().detune)!==0,'modulation reapplied before zero wheel');
  await patch({modWheel:0});
  await measurePitch('mod wheel zero',b4);
  for(const wheel of [25,75]){
    const ratio=2**(((wheel-50)/50)*200/1200);
    await patch({pitchWheel:wheel});h.synth.triggerAttack('A4');
    await measurePitch(`bent A4 wheel ${wheel}`,440*ratio);
    h.synth.triggerAttack('B4');await measurePitch(`successive bent B4 wheel ${wheel}`,b4*ratio);
    await patch({oscillatorModulationOn:true,modWheel:100});
    await measurePitch(`bend plus modulation wheel ${wheel}`,b4*ratio*modRatio);
    await patch({oscillatorModulationOn:false});
    await measurePitch(`modulation off preserves bend ${wheel}`,b4*ratio);
    await patch({pitchWheel:50});await measurePitch(`bend centered from ${wheel}`,b4);
  }
  assert(JSON.stringify(stablePitchGraph)===JSON.stringify({createdOsc,createdGain,connects,disconnects,starts,stops,createdControls,controlStarts,controlStops}),'pitch controls do not allocate or reconnect voices');
  root.unmount();assert(live.size===0&&liveControls.size===0,'no live voice or control sources after unmount');assert(starts===stops&&controlStarts===controlStops,'every source generation retires exactly once');
  assert([...edges].filter(([n])=>n!==mixer&&n!==vca&&n!==silent).every(([,e])=>e.size===0),'no retained voice edges');
  await ctx.close();div.remove();result.voices.push({requestedRate:rate,actualRate:ctx.sampleRate,heldRms:held,releaseRms:tail,endedRms:ended,handbackHz:pitch,before,after,liveAfterTeardown:live.size,controlsAfterTeardown:liveControls.size,finalControlStarts:controlStarts,finalControlStops:controlStops});
 }
 return result;
};
const response=await send('Runtime.evaluate',{expression:`(${browserRun.toString()})()`,awaitPromise:true,returnByValue:true});
fs.writeFileSync(process.argv[2] ?? '/tmp/minimoog-voice-browser-result.json',JSON.stringify(response,null,2));
clearTimeout(watchdog);console.log(JSON.stringify(response,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();
if(response.exceptionDetails)process.exitCode=1;
