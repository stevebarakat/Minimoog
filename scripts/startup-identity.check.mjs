// Phase 7C production startup, UI identity and consumed-link recovery; trusted CDP input.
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
async function reload() {
  await evaluate('document.documentElement.dataset.leaving="true"');
  await send('Page.reload');
  await until(`!document.documentElement.dataset.leaving && document.readyState==='complete'`);
}
async function key(key, code, virtual, modifiers = 0) {
  await send('Page.bringToFront');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtual, modifiers, ...(key === 'Enter' || key === ' ' ? {text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '} : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual, modifiers });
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
const saved = () => evaluate(`JSON.parse(localStorage.getItem('minimoog:synth-settings'))`);
async function edit(rate) {
  await power(rate);
  await send('Page.bringToFront');
  // The clicked rocker queues a focus callback. Observe stable focus across frames rather
  // than assuming that programmatic focus has survived that callback or adding a sleep.
  await evaluate(`(async()=>{const n=document.querySelector('#main-volume'),end=performance.now()+15000;while(performance.now()<end){n.focus();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);if(document.activeElement===n&&!n.classList.contains('disabled'))return true;}throw Error('stable knob focus timeout');})()`);
  await key('ArrowRight', 'ArrowRight', 39);
  await until(`Number(document.querySelector('#main-volume').getAttribute('aria-valuenow'))>0`);
  const s = await saved(); assert.ok(s.mainVolume > 0); return s.mainVolume;
}
function instrument(rate) {
  return `window.urlReview={voices:[],gains:[],ready:false};const AC=AudioContext,connect=AudioNode.prototype.connect;
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.mute:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
try {for(const rate of [44100,48000,96000]){const i=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)});try{for(const kind of ['pitch','tuner','main-output','sound']){
 const seed=await send('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));`});
 await navigate(app);await ready();await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:seed.identifier});
 const name=await evaluate(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label')`);assert.ok(!name.includes('Modified'));
 assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),null);await power(rate);
 if(kind==='pitch'){
 // Exercise the supported keyboard bend/release path; the old drag fixture
 // could remain centered without ever generating a nonzero bend.
 await evaluate(`(async()=>{const p=document.querySelector('[role="slider"][aria-label="Pitch"]');p.focus();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);p.focus();return true;})()`);
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38});
 await until(`JSON.parse(localStorage.getItem('minimoog:synth-settings')).pitchWheel!==50`);
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38});
 await until(`JSON.parse(localStorage.getItem('minimoog:synth-settings')).pitchWheel===50`);
 }else if(kind==='tuner')await pointer('[role="button"][aria-label="Tuner"]');else if(kind==='main-output')await pointer('[role="button"][aria-label="Main Output"]');else await edit(rate);
 const expected=kind==='sound'?name.replace(/, Active$/,', Modified'):name;
 await until(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label')===${JSON.stringify(expected)}`);
 const id=await evaluate(`localStorage.getItem('lastLoadedPresetId')`);assert.ok(id,'startup origin persists for utility and sound writes');
 await reload();await ready();assert.equal(await evaluate(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label')`),expected);
 rows.push({kind,rate,persistedId:id,name:expected,reload:true});
 }}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:i.identifier});}}}
catch(error){failure={message:String(error),phase,events};throw error;}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/startup-identity.json',JSON.stringify({browser:version.Browser,rows,failure},null,2)+'\n');await send('Page.navigate',{url:'about:blank'});ws.close();}console.log(rows.length,'startup identity reload checks');
