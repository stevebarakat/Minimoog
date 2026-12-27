// Manual full-app native audio smoke check. See docs/persistent-oscillators.md.
import fs from 'node:fs';
const targets = await (await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.enable');
const requestedRate=Number(process.argv.find(arg=>arg.startsWith('--rate='))?.split('=')[1]??48000);


await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
window.voiceSmoke={contexts:[],errors:[],filterEvents:[],requestedRate:${requestedRate}};window.addEventListener('error',e=>voiceSmoke.errors.push(e.message));
const post=MessagePort.prototype.postMessage;
MessagePort.prototype.postMessage=function(message,...args){if(message?.envelopeAttack||message?.envelopeRelease)voiceSmoke.filterEvents.push({time:voiceSmoke.contexts[0]?.context.currentTime,message:structuredClone(message)});return post.call(this,message,...args);};
const originalConnect=AudioNode.prototype.connect,originalDisconnect=AudioNode.prototype.disconnect;const NativeContext=AudioContext;
window.AudioContext=class extends NativeContext{constructor(options){super({...options,sampleRate:${requestedRate}});const meter=this.createAnalyser();meter.fftSize=1024;const mute=this.createGain();mute.gain.value=0;originalConnect.call(meter,mute);originalConnect.call(mute,this.destination);voiceSmoke.contexts.push({context:this,meter,mute,oscillators:[],controls:[],edges:new Map(),starts:0,stops:0,controlStarts:0,controlStops:0});}};
const originalConst=NativeContext.prototype.createConstantSource;
NativeContext.prototype.createConstantSource=function(){const node=originalConst.call(this),record=voiceSmoke.contexts.find(r=>r.context===this);record.controls.push(node);const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{record.controlStarts++;return start(...args);};node.stop=(...args)=>{record.controlStops++;return stop(...args);};return node;};
const originalOsc=NativeContext.prototype.createOscillator;
NativeContext.prototype.createOscillator=function(){const node=originalOsc.call(this);const record=voiceSmoke.contexts.find(r=>r.context===this);record.oscillators.push(node);const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{record.starts++;return start(...args);};node.stop=(...args)=>{record.stops++;return stop(...args);};return node;};
AudioNode.prototype.connect=function(target,...args){const record=voiceSmoke.contexts.find(r=>r.context===this.context);if(record){if(!record.edges.has(this))record.edges.set(this,new Set());record.edges.get(this).add(target);}return originalConnect.call(this,record&&target===this.context.destination?record.meter:target,...args);};
AudioNode.prototype.disconnect=function(target,...args){const record=voiceSmoke.contexts.find(r=>r.context===this.context);if(record?.edges.has(this)){if(target===undefined)record.edges.get(this).clear();else record.edges.get(this).delete(target);}return originalDisconnect.apply(this,arguments);};
`});
await send('Page.navigate',{url:process.env.VOICE_APP_URL ?? 'http://localhost:5173/'});await new Promise(r=>setTimeout(r,1500));
const smoke=async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms));const assert=(v,m)=>{if(!v)throw new Error(m);};
 const text=await(await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
 const url=text.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];const {useSynthStore:store}=await import(url);
 const state=store.getState();store.setState({options:{...state.options,welcomeTour:false,onboardingVisible:false},filterModulationOn:false,decaySwitchOn:true,loudnessAttack:0,loudnessDecay:0,delay:{...state.delay,enabled:false},reverb:{...state.reverb,enabled:false},mixer:{...state.mixer,noise:{...state.mixer.noise,enabled:true}}});
 const readyDeadline=performance.now()+10000;while(!document.querySelector('[data-testid="power-button"]')){assert(performance.now()<readyDeadline,'Application power control did not become ready: '+voiceSmoke.errors.join('; '));await wait(10);}
 document.querySelector('[data-testid="power-button"]').click();await wait(2000);
 const record=voiceSmoke.contexts[0];assert(record,'initialized context');assert(record.context.sampleRate===voiceSmoke.requestedRate,'Actual app sample rate matches request');
 const rms=()=>{const a=new Float32Array(record.meter.fftSize);record.meter.getFloatTimeDomainData(a);return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);};
 assert(record.oscillators.length===3&&record.starts===3&&record.stops===0,'three live voices in app');assert(rms()===0,'noise-on idle silence');
 const key=n=>document.querySelector('[data-testid="key-'+n+'"]');const press=n=>key(n).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1}));const lift=n=>key(n).dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));
 press('C4');await wait(200);const sounding=rms();assert(sounding>0,'app output chain produces signal');lift('C4');await wait(350);assert(rms()===0,'app release to zero with noise on');
 for(let i=0;i<100;i++){press(i%2?'E4':'C4');lift(i%2?'E4':'C4');}
 await wait(350);assert(record.oscillators.length===3&&record.starts===3&&record.stops===0,'flat app voices over 100 pointer notes');assert(rms()===0,'rapid app silence');
 window.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',bubbles:true}));await wait(100);assert(rms()>0,'QWERTY note signal');window.dispatchEvent(new KeyboardEvent('keyup',{key:'a',code:'KeyA',bubbles:true}));await wait(350);assert(rms()===0,'QWERTY release zero');
 const pitchChecks=[];
 const commit=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const trackingChecks=[];
 const {calculateKeyboardControlledCutoff}=await import('/src/utils/core/index.ts');
 const expected=semitones=>{const x=semitones/12;return calculateKeyboardControlledCutoff(-2,x*(1+Math.abs(x)*.25));};
 const q=(on,key)=>window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{key,code:key==='g'?'KeyG':'KeyH',bubbles:true}));
 for(const glideOn of [false,true]){
   store.setState({glideOn,filterCutoff:-2,filterContourAmount:5,filterModulationOn:false,keyboardControl1:true,keyboardControl2:true});await commit();
   const check=(label,n,action,release=false)=>{const count=voiceSmoke.filterEvents.length;action();const fresh=voiceSmoke.filterEvents.slice(count).filter(e=>release?e.message.envelopeRelease:e.message.envelopeAttack);assert(fresh.length===1,'Exactly one filter event for '+label);const payload=release?fresh[0].message.envelopeRelease:fresh[0].message.envelopeAttack;const value=release?payload.targetCutoff:payload.startCutoff;assert(Math.abs(value-expected(n))<=1e-9,'Owned note cutoff '+label+': '+value+' vs '+expected(n));trackingChecks.push({glideOn,label,cutoff:value,expected:expected(n),payload});};
   check('QWERTY G4 first',7,()=>q(true,'g'));
   check('pointer C5 overlap',12,()=>press('C5'));
   check('QWERTY G4 handback',7,()=>lift('C5'));
   check('QWERTY G4 release',7,()=>q(false,'g'),true);
   check('pointer G4 retrigger',7,()=>press('G4'));
   check('QWERTY A4 overlap',9,()=>q(true,'h'));
   check('pointer G4 handback',7,()=>q(false,'h'));
   check('pointer G4 release',7,()=>lift('G4'),true);
   await wait(350);
 }
 const current=store.getState();
 store.setState({masterTune:0,pitchWheel:50,oscillatorModulationOn:false,modWheel:0,glideOn:false,osc3Control:true,filterCutoff:0,filterEmphasis:0,filterContourAmount:0,keyboardControl1:false,keyboardControl2:false,osc3FilterEgSwitch:true,filterAttack:0,filterDecay:0,filterSustain:10,modMix:0,
   mixer:{...current.mixer,noise:{...current.mixer.noise,enabled:false},external:{...current.mixer.external,enabled:false}},
   ...Object.fromEntries([1,2,3].map(index=>['oscillator'+index,{...current['oscillator'+index],frequency:0,range:'8',waveform:'triangle',enabled:false,volume:5}]))});
 record.meter.fftSize=16384;
 const pitchMeter=record.context.createAnalyser();pitchMeter.fftSize=16384;pitchMeter.connect(record.mute);
 const audioWait=async seconds=>{const at=record.context.currentTime+seconds,end=performance.now()+10000;while(record.context.currentTime<at){if(performance.now()>end)throw Error('App audio clock stalled');await wait(5);}};
 // Observe a fully committed patch, then a complete post-transition analyser
 // window. The allowance is the 3ms ramp, 16ms sampler, native base latency
 // and one render quantum; starting before React commits can mix old pitch in.
 const settle=async()=>{await commit();await audioWait(.003+.016+record.meter.fftSize/record.context.sampleRate+record.context.baseLatency+128/record.context.sampleRate);};
 const checkPitch=(voice,label,expected)=>{
   const a=new Float32Array(pitchMeter.fftSize);pitchMeter.getFloatTimeDomainData(a);const zeros=[];
   for(let i=1;i<a.length;i++)if(a[i-1]<=0&&a[i]>0)zeros.push(i-1-a[i-1]/(a[i]-a[i-1]));
   assert(zeros.length>4,'App tone must have a measurable fundamental');
   const span=zeros.at(-1)-zeros[0],hz=(zeros.length-1)*record.context.sampleRate/span,bound=1200*Math.log2(1+2/(span-2));
   assert(Math.abs(1200*Math.log2(hz/expected))<=bound,'App OSC'+voice+' '+label+': '+hz+' vs '+expected+' native '+JSON.stringify({inputs:[...record.edges].filter(([,targets])=>targets.has(record.oscillators[voice-1].detune)).map(([node])=>({gain:node.gain?.value,raw:[...record.edges].filter(([,targets])=>targets.has(node)).map(([source])=>source.offset?.value)})),frequency:record.oscillators[voice-1]?.frequency.value,detune:record.oscillators[voice-1]?.detune.value,state:{master:store.getState().masterTune,oscillator:store.getState()['oscillator'+voice],glide:store.getState().glideOn,cutoff:store.getState().filterCutoff,emphasis:store.getState().filterEmphasis,noise:store.getState().mixer.noise.enabled}}));
   const post=new Float32Array(record.meter.fftSize);record.meter.getFloatTimeDomainData(post);const outputZeros=[];
   for(let i=1;i<post.length;i++)if(post[i-1]<=0&&post[i]>0)outputZeros.push(i-1-post[i-1]/(post[i]-post[i-1]));
   const outputHz=outputZeros.length>4?(outputZeros.length-1)*record.context.sampleRate/(outputZeros.at(-1)-outputZeros[0]):null;
   assert(outputHz!==null&&Math.abs(1200*Math.log2(outputHz/expected))<=bound,'Final app output pitch '+voice+' '+label+': '+JSON.stringify({outputHz,expected,bound,rawHz:hz}));
   pitchChecks.push({voice,label,expected,hz,boundCents:bound,measurement:'app-owned oscillator before filter/effects',outputHz,outputCents:outputHz?1200*Math.log2(outputHz/expected):null});
 };
 for(const voice of [1,2,3]){
   const keyName='oscillator'+voice, fine=[2,-1,0][voice-1];
   store.setState({masterTune:0,pitchWheel:50,oscillatorModulationOn:false,modWheel:0,
     ...Object.fromEntries([1,2,3].map(index=>['oscillator'+index,{...store.getState()['oscillator'+index],frequency:0,enabled:index===voice}]))});
   await commit(); // Use the committed keyboard/synth callbacks for the selected patch.
   record.oscillators[voice-1].connect(pitchMeter);
   press('A4');await settle();const initial=440*2**(fine/1200);checkPitch(voice,'initial fine offset',initial);
   store.setState({masterTune:1});await settle();checkPitch(voice,'live master',initial*2**(1/12));
   store.setState({[keyName]:{...store.getState()[keyName],frequency:-1}});await settle();checkPitch(voice,'live oscillator knob',initial);
   store.setState({pitchWheel:75});await settle();checkPitch(voice,'positive bend',initial*2**(100/1200));
   store.setState({oscillatorModulationOn:true,modWheel:100});await settle();checkPitch(voice,'bend plus constant held EG modulation',initial*2**(250/1200));
   store.setState({modWheel:50});await settle();checkPitch(voice,'modulation depth edit',initial*2**(137.5/1200));
   store.setState({oscillatorModulationOn:false});await settle();checkPitch(voice,'modulation off preserves bend',initial*2**(100/1200));
   store.setState({pitchWheel:25});await settle();checkPitch(voice,'negative bend',initial*2**(-100/1200));
   store.setState({pitchWheel:50});await settle();checkPitch(voice,'bend center',initial);
   lift('A4');press('B4');await settle();checkPitch(voice,'subsequent note',initial*2**(2/12));lift('B4');await audioWait(.052+record.meter.fftSize/record.context.sampleRate+record.context.baseLatency+128/record.context.sampleRate);assert(rms()===0,'Isolated app voice releases completely');record.oscillators[voice-1].disconnect(pitchMeter);
 }
 // Approved keyboard-off application reference: gated fixed pitch, not a
 // hardware-calibrated anchor and not the separate synthetic modulation source.
 const osc3Checks=[];
 record.meter.fftSize=pitchMeter.fftSize=32768;
 record.oscillators[2].connect(pitchMeter);
 const osc3Patch=async values=>{const events=voiceSmoke.filterEvents.length;store.setState(values);await settle();assert(voiceSmoke.filterEvents.length===events,'OSC3 controls cannot retrigger shared contours');};
 // Open the existing filter for wide-range pitch metrology: at cutoff 0 the
 // highest saved pitch has no usable final-output zero crossings.
 await osc3Patch({filterCutoff:5,osc3Control:false,masterTune:0,pitchWheel:50,oscillatorModulationOn:false,modWheel:0,glideOn:false,
   oscillator3:{...store.getState().oscillator3,enabled:true,volume:5,range:'8',frequency:0}});
 const fixed=(label,expected)=>{checkPitch(3,label,expected);osc3Checks.push(pitchChecks.at(-1));};
 press('C4');await settle();fixed('keyboard off C4',440);
 lift('C4');press('G4');await settle();fixed('keyboard off G4',440);
 for(const frequency of [-12,-8,-4,0,4,8,12]){
   await osc3Patch({oscillator3:{...store.getState().oscillator3,frequency}});
   fixed('off knob '+frequency,Math.max(20,440*2**(frequency*3/8)));
 }
 for(const [range,factor]of [['32',.25],['16',.5],['8',1],['4',2],['2',4],['lo',.5]]){
   await osc3Patch({oscillator3:{...store.getState().oscillator3,frequency:0,range}});
   fixed('off footage '+range,440*factor);
 }
 await osc3Patch({masterTune:1,pitchWheel:75,oscillator3:{...store.getState().oscillator3,range:'8',frequency:4}});
 fixed('off wide knob plus master and bend',440*2**(1.5+1/12+100/1200));
 await osc3Patch({oscillatorModulationOn:true,modWheel:100});
 fixed('off bend plus modulation',440*2**(1.5+1/12+250/1200));
 await osc3Patch({osc3Control:true});
 fixed('rejoin held G4 with tuning bend modulation',391.99543598174927*2**(5/12+250/1200));
 // Mixer mute is measured after the voice gain. The unchanged filter may
 // retain a tail with the VCA held open; final note-off still must reach zero.
 record.oscillators[2].disconnect(pitchMeter);
 const voice3Gain=[...record.edges.get(record.oscillators[2])].find(node=>node instanceof GainNode);
 voice3Gain.connect(pitchMeter);
 const dryRms=()=>{const a=new Float32Array(pitchMeter.fftSize);pitchMeter.getFloatTimeDomainData(a);return Math.sqrt(a.reduce((sum,value)=>sum+value*value,0)/a.length);};
 const mixerTails=[];
 await osc3Patch({osc3Control:false,oscillatorModulationOn:false,modWheel:0,pitchWheel:50,masterTune:0,
   oscillator3:{...store.getState().oscillator3,frequency:0,enabled:false}});
 assert(dryRms()===0,'OSC3 mixer disable silences the dry voice with VCA open');mixerTails.push({control:'mixer disable',dryRms:dryRms(),finalRms:rms()});
 await osc3Patch({oscillator3:{...store.getState().oscillator3,enabled:true,volume:0}});
 assert(dryRms()===0,'OSC3 zero volume silences the dry voice with VCA open');mixerTails.push({control:'zero volume',dryRms:dryRms(),finalRms:rms()});
 await osc3Patch({oscillator3:{...store.getState().oscillator3,volume:5}});fixed('mixer re-enabled off',440);
 lift('G4');await settle();assert(rms()===0,'Off-mode OSC3 releases through shared VCA');
 voice3Gain.disconnect(pitchMeter);
 pitchMeter.disconnect();
 assert(record.controls.length===3&&record.controlStarts===3&&record.controlStops===0,'App retains exactly three modulation control sources');
 document.querySelector('[data-testid="power-button"]').click();await wait(100);assert(record.context.state==='suspended','power off suspends');document.querySelector('[data-testid="power-button"]').click();await wait(250);assert(record.context.state==='running','power on resumes');assert(record.oscillators.length===3&&record.starts===3&&record.stops===0&&record.controls.length===3&&record.controlStarts===3&&record.controlStops===0,'power cycle reused voice and control sources');assert(rms()===0,'power-cycle idle silence');
 assert(voiceSmoke.errors.length===0,'no page errors');return {browser:navigator.userAgent,actualRate:record.context.sampleRate,contexts:voiceSmoke.contexts.length,createdOscillators:record.oscillators.length,createdControls:record.controls.length,controlStarts:record.controlStarts,controlStops:record.controlStops,pitchChecks,osc3Checks,mixerTails,trackingChecks,starts:record.starts,stops:record.stops,noiseOnIdleRms:rms(),heldRms:sounding,pageErrors:voiceSmoke.errors};
};
const response=await send('Runtime.evaluate',{expression:`(${smoke.toString()})()`,awaitPromise:true,returnByValue:true});
fs.writeFileSync(process.argv.slice(2).find(arg=>!arg.startsWith('--')) ?? '/tmp/minimoog-voice-app-result.json',JSON.stringify(response,null,2));console.log(JSON.stringify(response,null,2));await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});await send('Page.navigate',{url:'about:blank'});ws.close();if(response.exceptionDetails)process.exitCode=1;
