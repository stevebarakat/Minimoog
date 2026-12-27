import fs from 'node:fs/promises';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9242';
const targets=await(await fetch(`${endpoint}/json`)).json();
const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const watchdog=setTimeout(()=>{console.error('Native composition checks timed out');process.exit(1);},240000);
const capture=async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const until=async f=>{const end=performance.now()+15000;while(!f()){if(performance.now()>end)throw Error('Native audio/DOM timeout');await wait(3);}};
 await until(()=>document.querySelector('[data-testid="power-button"]'));
 document.querySelector('[data-testid="power-button"]').click();await until(()=>probe.ready);await wait(100);
 const ctx=probe.context; if(ctx.sampleRate!==probe.rate)throw Error('Actual sample rate mismatch');
 const key=document.querySelector('[data-testid="key-C4"]');
 const action=on=>key.dispatchEvent(new PointerEvent(on?'pointerdown':'pointerup',{bubbles:true,pointerId:1}));
 action(true);const start=ctx.currentTime;
 const readings=[];
 for(const [label,at] of [['attack',.45],['decay',1.25],['sustain',2.0],['release',2.65]]){
  if(label==='release'){await until(()=>ctx.currentTime>=start+2.3);action(false);}
  await until(()=>ctx.currentTime>=start+at);
  const values=[];
  for(let n=0;n<12;n++){
   const a=new Float32Array(probe.meter.fftSize);probe.meter.getFloatTimeDomainData(a);
   if(a.some(x=>!Number.isFinite(x)))throw Error('Nonfinite native output');
   const hz=261.6255653005986*2**(2/1200);let energy=0;
   for(const harmonic of [4,6,8]){let re=0,im=0;for(let i=0;i<a.length;i++){const phase=2*Math.PI*hz*harmonic*i/ctx.sampleRate;re+=a[i]*Math.cos(phase);im+=a[i]*Math.sin(phase);}energy+=(re*re+im*im)/a.length**2;}
   values.push(energy);await wait(5);
  }
  readings.push({label,actualTime:ctx.currentTime-start,bandEnergy:values.reduce((a,b)=>a+b,0)/values.length});
 }
 await until(()=>ctx.currentTime>=start+3.5);
 if(!probe.messages.some(m=>m.filterControls)||probe.messages.some(m=>m.setEnvelopeActive!==undefined))throw Error('Expected current composition protocol, received obsolete app build');
 if(probe.errors.length)throw Error(probe.errors.join(';'));
 if(probe.voices!==3||probe.controls!==3||probe.stops!==0)throw Error('Graph resource regression');
 return {rate:ctx.sampleRate,modulationInputProbe:.5,readings,voices:probe.voices,controls:probe.controls,stops:probe.stops,messages:probe.messages};
};
const rows=[];
try{
 await send('Page.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Network.setCacheDisabled',{cacheDisabled:true});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 for(const rate of (process.argv.find(a=>a.startsWith('--rate='))?[Number(process.argv.find(a=>a.startsWith('--rate=')).split('=')[1])]:[44100,48000,96000]))for(const mode of ['plain','zero','both','no-contour']){
  const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
   localStorage.clear();window.probe={rate:${rate},voices:0,controls:0,stops:0,errors:[],messages:[]};
   addEventListener('error',e=>probe.errors.push(e.message));addEventListener('unhandledrejection',e=>probe.errors.push(String(e.reason)));
   const Native=AudioContext,connect=AudioNode.prototype.connect;
   window.AudioContext=class extends Native{constructor(options){super({...options,sampleRate:${rate}});probe.context=this;probe.meter=this.createAnalyser();probe.meter.fftSize=2048;probe.mute=this.createGain();probe.mute.gain.value=0;connect.call(probe.meter,probe.mute);connect.call(probe.mute,this.destination);}};
   AudioNode.prototype.connect=function(target,...rest){return connect.call(this,target===this.context.destination?probe.mute:target,...rest);};
   for(const [method,count]of[['createOscillator','voices'],['createConstantSource','controls']]){const native=Native.prototype[method];Native.prototype[method]=function(){probe[count]++;const n=native.call(this),stop=n.stop.bind(n);n.stop=(...a)=>{probe.stops++;return stop(...a);};return n;};}
   const Worklet=AudioWorkletNode;window.AudioWorkletNode=class extends Worklet{constructor(...args){super(...args);if(String(args[1]).includes('huovilainen'))connect.call(this,probe.meter);this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')probe.ready=true;});this.port.start();}};
   const post=MessagePort.prototype.postMessage;MessagePort.prototype.postMessage=function(m,...rest){if(m&&!(m instanceof ArrayBuffer)){probe.messages.push(m);if(${JSON.stringify(mode)}==='no-contour'&&m.envelopeAttack)return;}if(m?.filterModulation)m={...m,filterModulation:{...m.filterModulation,signal:.5}};return post.call(this,m,...rest);};
  `});
  const params=new URLSearchParams({filter_type:'huovilainen',filter_cutoff:'-2',filter_emphasis:'0',filter_contour:'5',filter_attack:'5',filter_decay:'5',filter_sustain:'4',filter_mod_on:String(mode!=='plain'),mod_wheel:String(['both','no-contour'].includes(mode)?30:0),osc_mod_on:'false',osc3_filter_eg:'false',mod_mix:'0',keyboard_control1:'true',keyboard_control2:'true',loudness_attack:'0',loudness_decay:'0',loudness_sustain:'10',decay_switch:'false',effects_enabled:'false',mix_noise_enabled:'false',mix_noise_vol:'0',mix_noise_type:'white',master_tune:'0',glide_on:'false',osc1_waveform:'sawtooth',osc1_freq:'0',osc1_range:'8',osc1_enabled:'true',osc1_volume:'5',osc2_enabled:'false',osc2_waveform:'triangle',osc2_freq:'0',osc2_range:'8',osc2_volume:'5',osc3_enabled:'false',osc3_waveform:'pulse1',osc3_range:'8'});
  await send('Page.navigate',{url:`${process.env.VOICE_APP_URL??'http://127.0.0.1:5192/'}?${params}`});await new Promise(r=>setTimeout(r,500));
  const result=await send('Runtime.evaluate',{expression:`(${capture.toString()})()`,awaitPromise:true,returnByValue:true});
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);
  rows.push({mode,...result.result.value});
  console.log(rate,mode,'captured');
 }
 for(const rate of [...new Set(rows.map(row=>row.rate))]){
  const lookup=mode=>rows.find(r=>r.rate===rate&&r.mode===mode);
  for(let phase=0;phase<4;phase++){
   const p=lookup('plain').readings[phase].bandEnergy,z=lookup('zero').readings[phase].bandEnergy,b=lookup('both').readings[phase].bandEnergy,c=lookup('no-contour').readings[phase].bandEnergy;
   if(!(p>1e-8&&b>1e-8))throw Error(`Silent spectral precondition ${rate} ${phase}`);
   if(Math.abs(z/p-1)>.15)throw Error(`Native zero-wheel contour mismatch ${rate} ${phase}: ${z/p}`);
   if(Math.abs(b/p-1)<.02||Math.abs(b/c-1)<.02)throw Error(`Missing native simultaneous contribution ${rate} ${phase}`);
  }
 }
}finally{clearTimeout(watchdog);await fs.writeFile(process.argv[2]??'/tmp/filter-composition-native.json',JSON.stringify(rows,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();}
