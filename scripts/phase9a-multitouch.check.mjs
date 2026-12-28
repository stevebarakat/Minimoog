// PR #42 two-contact regressions; trusted touch input and rendered production audio.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9271';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5214';
const rows = [], events = [];
let failure, phase = "startup";
const version = await (await fetch(endpoint + '/json/version')).json();
const target = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let serial = 0;
const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.bindingCalled') events.push(JSON.parse(m.params.payload));
  if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 20000 }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(expression) {
  const end = Date.now() + 20000;
  while (Date.now() < end) { try { if (await evaluate(expression)) return; } catch { /* navigation can destroy an old execution context */ } await wait(25); }
  throw Error('Native readiness timeout: ' + expression);
}
const ready = () => until(`document.readyState==='complete' && !!document.querySelector('[data-testid="power-button"]') && !!document.querySelector('[aria-label^="Select a preset"]')`);
async function navigate(url) {
  // Invalidate the old DOM before asking the browser to commit another document.
  await evaluate('document.documentElement.dataset.leaving="true"');
  await send('Page.navigate', { url });
  await until(`!document.documentElement.dataset.leaving && document.readyState==='complete'`);
}
async function hit(selector, scroll = true) {
  return evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b)throw Error('missing target');${scroll ? "b.scrollIntoView({block:'center'});" : ''}const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y),s=getComputedStyle(b);return {x,y,width:r.width,height:r.height,hit:b===h||b.contains(h),hitTag:h?.tagName,font:s.fontSize,outline:s.outlineStyle,outlineWidth:s.outlineWidth,visible:x>=0&&y>=0&&x<innerWidth&&y<innerHeight};})()`);
}
async function pointer(selector, scroll = true) {
  const rect = await hit(selector, scroll);
  assert.ok(rect.hit && rect.visible, 'physical hit target ' + JSON.stringify(rect));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  return rect;
}
async function power(rate) {
  if (!(await evaluate(`urlReview.context?.state==='running'`))) await pointer('[role="button"][aria-label="Power Switch"]');
  await until(`urlReview.context?.state==='running' && urlReview.ready`);
  assert.equal(await evaluate('urlReview.context.sampleRate'), rate);
  assert.equal(await evaluate('urlReview.voices.length'), 3);
  assert.ok(await evaluate('urlReview.voices.every(o=>Number.isFinite(o.frequency.value)&&Number.isFinite(o.detune.value)) && urlReview.gains.every(g=>Number.isFinite(g.gain.value))'));
}
function instrument(rate) {
  return `window.urlReview={voices:[],gains:[],ready:false};const AC=AudioContext,connect=AudioNode.prototype.connect;
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;urlReview.creationGesture=navigator.userActivation.isActive;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);this.meter=this.createAnalyser();this.meter.fftSize=8192;connect.call(this.meter,this.mute);urlReview.meter=this.meter;}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.meter:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}

async function usableDialog() {
  await until(`(()=>{const d=document.querySelector('[role="dialog"]');return !!d&&Number(getComputedStyle(d).opacity)>.99&&d.getAnimations({subtree:true}).every(a=>a.playState!=='running');})()`);
}
async function keyEvent(type,key,code,virtual,modifiers=0){await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,modifiers,...(key==='Enter'||key===' '?{text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '}: {})});}
async function key(key,code,virtual,modifiers=0){await keyEvent('keyDown',key,code,virtual,modifiers);await keyEvent('keyUp',key,code,virtual,modifiers);}
const resize=async(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});

const patch=new URLSearchParams({loudness_attack:'0',loudness_decay:'0',loudness_sustain:'10',decay_switch:'false',filter_type:'huovilainen',filter_cutoff:'5',filter_emphasis:'0',filter_contour:'0',filter_attack:'0',filter_decay:'0',filter_sustain:'0',filter_mod_on:'false',keyboard_control1:'false',keyboard_control2:'false',osc_mod_on:'false',glide_on:'false',master_tune:'0',pitch_wheel:'50',mod_wheel:'0',effects_enabled:'false',mix_noise_enabled:'false',mix_noise_type:'white',mix_noise_vol:'0',mix_ext_vol:'0',osc3_control:'true'});
for(const n of [1,2,3])for(const[k,v]of Object.entries({waveform:'triangle',range:'8',freq:'0',enabled:String(n===1),volume:'5'}))patch.set(`osc${n}_${k}`,v);
const active=note=>until(note?`document.querySelector('[data-note="${note}"]').getAttribute('aria-pressed')==='true'`:`!document.querySelector('[data-note][aria-pressed="true"]')`);
async function audio(note){
 await active(note);const end=await evaluate('urlReview.context.currentTime+.4+urlReview.meter.fftSize/urlReview.context.sampleRate');await until(`urlReview.context.currentTime>=${end}`);
 const m=await evaluate(`(()=>{const a=new Float32Array(urlReview.meter.fftSize);urlReview.meter.getFloatTimeDomainData(a);const zeros=[];for(let i=1;i<a.length;i++)if(a[i-1]<=0&&a[i]>0)zeros.push(i);const span=zeros.at(-1)-zeros[0];return {rms:Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length),crossings:zeros.length,frequency:(zeros.length-1)*urlReview.context.sampleRate/span,bound:1200*Math.log2(1+2/(span-2))};})()`);
 if(note){const midi={C4:60,D4:62,F4:65,G4:67,A4:69}[note],expected=440*2**((midi-69)/12)*2**(2/1200);assert.ok(m.rms>1e-4,'remaining note must have audible output '+JSON.stringify(m));assert.ok(m.crossings>3);m.expected=expected;m.cents=1200*Math.log2(m.frequency/expected);assert.ok(Math.abs(m.cents)<=m.bound,'existing zero-crossing pitch bound '+JSON.stringify(m));}
 else assert.equal(m.rms,0,'all contacts ended: production output silence');return {note,...m};
}
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
try{for(const rate of [44100,48000,96000]){
 const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));window.port={id:'test',type:'input',state:'connected',onmidimessage:null};Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map([['test',port]]),onstatechange:null})}});window.pointerTrace=[];for(const type of ['pointerdown','pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>pointerTrace.push({type,id:e.pointerId,trusted:e.isTrusted}),true);`});
 try{await resize(1440,1000);await navigate(app+'?'+patch);await ready();assert.ok(await evaluate(`!document.elementFromPoint(10,80).closest('button,input,label,[role="button"],[tabindex]')`));await send('Input.dispatchMouseEvent',{type:'mousePressed',x:10,y:80,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:10,y:80,button:'left',clickCount:1});await power(rate);await until('!!port.onmidimessage');
 const coords={};for(const note of ['C4','D4','F4'])coords[note]=await hit('[data-note="'+note+'"]',false);
 const points=new Map();
 // CDP touchEnd lists the lifted contact, not the remaining contacts.
 const touch=async(type,id,note)=>{const ending=points.get(id);if(note)points.set(id,{x:coords[note].x,y:coords[note].y,id});else points.delete(id);await send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[ending]:[...points.values()]});};
 for(const sequence of [1,2,3]){phase=`${rate} two-pointer sequence ${sequence}`;const measurements=[];
  await touch('touchStart',11,'C4');await active('C4');
  if(sequence===2){await touch('touchStart',22,'F4');await active('F4');await touch('touchMove',22,'C4');await active('C4');await touch('touchMove',22,'D4');await active('D4');await touch('touchEnd',22);measurements.push(await audio('C4'));await touch('touchEnd',11);}
  else{await touch('touchMove',11,'D4');await active('D4');await touch('touchStart',22,sequence===1?'C4':'D4');await active(sequence===1?'C4':'D4');await touch('touchEnd',11);measurements.push(await audio(sequence===1?'C4':'D4'));await touch('touchEnd',22);}
  measurements.push(await audio(null));rows.push({rate,actualRate:await evaluate('urlReview.context.sampleRate'),sequence,measurements});
 }
 phase=`${rate} shared contact and foreign-source cancellation`;
 await evaluate(`port.onmidimessage({data:new Uint8Array([144,67,100])})`);await active('G4');await keyEvent('keyDown','h','KeyH',72);await active('A4');
 await touch('touchStart',11,'C4');await touch('touchStart',22,'C4');await touch('touchEnd',11);const shared=await audio('C4');points.clear();await send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});const keyboard=await audio('A4');await keyEvent('keyUp','h','KeyH',72);const midi=await audio('G4');await evaluate(`port.onmidimessage({data:new Uint8Array([128,67,0])})`);await audio(null);rows.push({rate,shared,keyboard,midi,cancelPreservesOtherSources:true});
 phase=`${rate} power-off contacts`;await touch('touchStart',11,'C4');await touch('touchStart',22,'D4');await active('D4');await evaluate(`document.querySelector('[data-testid="power-button"]').closest('label').focus()`);await key(' ','Space',32);await until(`urlReview.context.state==='suspended'&&document.querySelector('[data-note="C4"]').disabled`);await touch('touchEnd',11);await active('D4');await touch('touchStart',33,'F4');await active('D4');await touch('touchEnd',33);await key(' ','Space',32);await until(`urlReview.context.state==='running'`);const resumed=await audio('D4');await touch('touchEnd',22);await audio(null);rows.push({rate,resumed,powerOffAdmissionAndRelease:true});
 phase=`${rate} hidden layout contacts`;await touch('touchStart',11,'C4');await touch('touchStart',22,'D4');await active('D4');await evaluate('window.savedContext=urlReview.context');await resize(760,1000);await until(`urlReview.context.state==='suspended'&&!document.querySelector('[data-note]')`);points.clear();await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await resize(1440,1000);await ready();await active(null);await power(rate);assert.ok(await evaluate('urlReview.context===savedContext'));await audio(null);const c=await hit('[data-note="C4"]',false);coords.C4=c;await touch('touchStart',44,'C4');const restarted=await audio('C4');await touch('touchEnd',44);await audio(null);rows.push({rate,layoutHidingRetiresContacts:true,contextReused:true,restarted});
 const trace=await evaluate('pointerTrace');assert.ok(trace.length>0&&trace.every(e=>e.trusted),'all touch/lost capture events trusted');assert.ok(new Set(trace.filter(e=>e.type==='pointerdown').map(e=>e.id)).size>=2);rows.push({rate,trustedPointerTrace:trace});
 }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
}
}catch(error){failure={message:String(error),phase,active:await evaluate(`Array.from(document.querySelectorAll('[data-note][aria-pressed="true"]')).map(e=>e.dataset.note)`),trace:await evaluate('pointerTrace')};throw error;}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/pr42-multitouch.json',JSON.stringify({browser:version.Browser,rows,failure},null,2)+'\n');await send('Page.close');ws.close();}console.log(rows.length,'multitouch audio records');
