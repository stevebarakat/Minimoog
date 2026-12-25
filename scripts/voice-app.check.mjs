// Manual full-app native audio smoke check. See docs/persistent-oscillators.md.
import fs from 'node:fs';
const targets = await (await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.enable');


await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`
window.voiceSmoke={contexts:[],errors:[]};window.addEventListener('error',e=>voiceSmoke.errors.push(e.message));
const originalConnect=AudioNode.prototype.connect;const NativeContext=AudioContext;
window.AudioContext=class extends NativeContext{constructor(...args){super(...args);const meter=this.createAnalyser();meter.fftSize=1024;const mute=this.createGain();mute.gain.value=0;originalConnect.call(meter,mute);originalConnect.call(mute,this.destination);voiceSmoke.contexts.push({context:this,meter,mute,oscillators:[],starts:0,stops:0});}};
const originalOsc=NativeContext.prototype.createOscillator;
NativeContext.prototype.createOscillator=function(){const node=originalOsc.call(this);const record=voiceSmoke.contexts.find(r=>r.context===this);record.oscillators.push(node);const start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{record.starts++;return start(...args);};node.stop=(...args)=>{record.stops++;return stop(...args);};return node;};
AudioNode.prototype.connect=function(target,...args){const record=voiceSmoke.contexts.find(r=>r.context===this.context);return originalConnect.call(this,record&&target===this.context.destination?record.meter:target,...args);};
`});
await send('Page.navigate',{url:process.env.VOICE_APP_URL ?? 'http://localhost:5173/'});await new Promise(r=>setTimeout(r,1500));
const smoke=async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms));const assert=(v,m)=>{if(!v)throw new Error(m);};
 const text=await(await fetch('/src/components/Minimoog/Minimoog.tsx')).text();
 const url=text.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];const {useSynthStore:store}=await import(url);
 const state=store.getState();store.setState({options:{...state.options,welcomeTour:false,onboardingVisible:false},filterModulationOn:false,decaySwitchOn:true,loudnessAttack:0,loudnessDecay:0,delay:{...state.delay,enabled:false},reverb:{...state.reverb,enabled:false},mixer:{...state.mixer,noise:{...state.mixer.noise,enabled:true}}});
 document.querySelector('[data-testid="power-button"]').click();await wait(2000);
 const record=voiceSmoke.contexts[0];assert(record,'initialized context');
 const rms=()=>{const a=new Float32Array(1024);record.meter.getFloatTimeDomainData(a);return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);};
 assert(record.oscillators.length===3&&record.starts===3&&record.stops===0,'three live voices in app');assert(rms()===0,'noise-on idle silence');
 const key=n=>document.querySelector('[data-testid="key-'+n+'"]');const press=n=>key(n).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1}));const lift=n=>key(n).dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));
 press('C4');await wait(200);const sounding=rms();assert(sounding>0,'app sounds through full filter graph');lift('C4');await wait(350);assert(rms()===0,'app release to zero with noise on');
 for(let i=0;i<100;i++){press(i%2?'E4':'C4');lift(i%2?'E4':'C4');}
 await wait(350);assert(record.oscillators.length===3&&record.starts===3&&record.stops===0,'flat app voices over 100 pointer notes');assert(rms()===0,'rapid app silence');
 window.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',bubbles:true}));await wait(100);assert(rms()>0,'QWERTY note signal');window.dispatchEvent(new KeyboardEvent('keyup',{key:'a',code:'KeyA',bubbles:true}));await wait(350);assert(rms()===0,'QWERTY release zero');
 document.querySelector('[data-testid="power-button"]').click();await wait(100);assert(record.context.state==='suspended','power off suspends');document.querySelector('[data-testid="power-button"]').click();await wait(250);assert(record.context.state==='running','power on resumes');assert(record.oscillators.length===3&&record.starts===3&&record.stops===0,'power cycle reused sources');assert(rms()===0,'power-cycle idle silence');
 assert(voiceSmoke.errors.length===0,'no page errors');return {browser:navigator.userAgent,actualRate:record.context.sampleRate,contexts:voiceSmoke.contexts.length,createdOscillators:record.oscillators.length,starts:record.starts,stops:record.stops,noiseOnIdleRms:rms(),heldRms:sounding,pageErrors:voiceSmoke.errors};
};
const response=await send('Runtime.evaluate',{expression:`(${smoke.toString()})()`,awaitPromise:true,returnByValue:true});
fs.writeFileSync(process.argv[2] ?? '/tmp/minimoog-voice-app-result.json',JSON.stringify(response,null,2));console.log(JSON.stringify(response,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();if(response.exceptionDetails)process.exitCode=1;
