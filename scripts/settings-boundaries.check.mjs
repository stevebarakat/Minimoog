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
const canonical = JSON.parse(await fs.readFile('src/utils/__tests__/fixtures/settings-baseline.json','utf8')).canonical;
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Network.setCacheDisabled',{cacheDisabled:true}); await send('Network.setBypassServiceWorker',{bypass:true});
await send('Emulation.setFocusEmulationEnabled',{enabled:true});
await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
async function start(rate, kind) {
 const prefs = kind==='malformed-ui' ? {welcomeTour:false,tooltips:'false',magnifyKnobs:7,onboardingVisible:null,extra:1} : {welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false};
 const open = kind==='malformed-ui' ? '["delay","bad","delay"]' : kind==='valid-ui' ? '["reverb"]' : '[]';
 const positions = kind==='malformed-ui' ? {delay:{x:20.25,y:80,extra:1},reverb:{x:'bad',y:0},unknown:{x:0,y:0}} : {reverb:{x:800.25,y:80.5}};
 const seed = await send('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.clear();localStorage.setItem('minimoog:synth-settings',${JSON.stringify(JSON.stringify(canonical))});localStorage.setItem('minimoog:options',${JSON.stringify(kind==='malformed-json'?'{bad':JSON.stringify(prefs))});localStorage.setItem('minimoog:effects-open',${JSON.stringify(open)});localStorage.setItem('minimoog:effects-positions',${JSON.stringify(JSON.stringify(positions))});urlReview.writes=[];const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){urlReview.writes.push(k);return set.call(this,k,v);};${kind==='denied'?"Storage.prototype.getItem=function(){throw Error('denied');};Storage.prototype.setItem=function(){throw Error('denied');};Storage.prototype.removeItem=function(){throw Error('denied');};":''}`});
 await navigate(app);await ready();await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:seed.identifier});
 await power(rate);
 if(kind!=='denied') {
  const current = await evaluate(`({prefs:JSON.parse(localStorage.getItem('minimoog:options')),open:JSON.parse(localStorage.getItem('minimoog:effects-open')),positions:JSON.parse(localStorage.getItem('minimoog:effects-positions')),writes:urlReview.writes})`);
  if(kind==='malformed-ui') {
   assert.deepEqual(current.prefs,{welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false});
   assert.deepEqual(current.open,['delay']);assert.deepEqual(current.positions,{delay:{x:20.25,y:80}});
   for(const k of ['minimoog:options','minimoog:effects-open','minimoog:effects-positions'])assert.equal(current.writes.filter(x=>x===k).length,1);
  }
  if(kind==='valid-ui') {assert.deepEqual(current.prefs,prefs);assert.deepEqual(current.open,['reverb']);assert.deepEqual(current.positions,positions);assert.equal(current.writes.length,0);}
  if(kind==='malformed-json')assert.deepEqual(current.prefs,{welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false});
  await reload();await ready();await power(rate);
  rows.push({kind,rate,actualRate:await evaluate('urlReview.context.sampleRate'),...current,reload:true});
 }else rows.push({kind,rate,actualRate:await evaluate('urlReview.context.sampleRate'),usable:true,finite:true});
}
async function choosePreset(name) {
 await pointer('[aria-label^="Select a preset"]');
 await until(`!!document.querySelector('[role="listbox"]')`);
 await evaluate(`{const b=[...document.querySelectorAll('[role="listbox"] button')].find(b=>b.textContent.includes(${JSON.stringify(name)}));if(!b)throw Error('missing preset');b.dataset.nativePreset='target';}`);
 await pointer('[data-native-preset="target"]');
 await until(`!document.querySelector('[role="listbox"]')`);
}
try {
 for(const rate of [44100,48000,96000]) {
  const injection = await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)});
  try {
   for(const kind of ['malformed-ui','valid-ui','malformed-json','denied']) {phase=JSON.stringify({rate,kind});await start(rate,kind);}
   // Separate clean startup keeps floating panels from obscuring the preset interaction.
   await start(rate,'clean');
   await choosePreset('Taurus Bass');
   await until(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label').includes('Taurus Bass, Active')`);
   assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),'taurus-bass');
   assert.ok(await evaluate(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label').includes('Taurus Bass')`));
   assert.ok(!(await saved()).presetId);
   const before=(await saved()).mainVolume,edited=await edit(rate);assert.notEqual(edited,before);
   await until(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label').includes('Taurus Bass, Modified')`);
   assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),'taurus-bass');
   assert.ok(await evaluate(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label').includes('Taurus Bass, Modified')`));
   await reload();await ready();await power(rate);assert.equal((await saved()).mainVolume,edited);
   assert.ok(await evaluate(`document.querySelector('[aria-label^="Select a preset"]').getAttribute('aria-label').includes('Taurus Bass, Modified')`));
   await choosePreset('Taurus Bass');
   await pointer('[aria-label="Copy current settings as URL to share or save"]');await until('!!urlReview.copied');
   const shared = await evaluate('urlReview.copied');
   await navigate('about:blank');await navigate(shared);await ready();
   const original=await saved();
   assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),null);
   const linkEdit=await edit(rate);await reload();await ready();assert.equal((await saved()).mainVolume,linkEdit);
   await pointer('[data-notification-open="shared-link"]');
   assert.ok(await evaluate(`document.querySelector('[data-notification-detail="shared-link"]').textContent.includes('Loaded saved settings that differ')`));
   await pointer('[aria-label="Close Shared settings link details"]');
   await evaluate(`localStorage.removeItem('minimoog:synth-settings')`);
   await reload();await ready();assert.deepEqual(await saved(),original);
   const deny=await send('Page.addScriptToEvaluateOnNewDocument',{source:`Storage.prototype.getItem=function(){throw Error('denied');};Storage.prototype.setItem=function(){throw Error('denied');};Storage.prototype.removeItem=function(){throw Error('denied');};`});
   await reload();await ready();
   assert.equal(await evaluate(`Number(document.querySelector('#main-volume').getAttribute('aria-valuenow'))`),original.mainVolume);
   assert.ok(await evaluate(`document.querySelector('[aria-label="Shared settings link"]').textContent.includes('Edits may be lost')`));
   await power(rate);
   rows.push({kind:'preset-identity-and-link-recovery',rate,actualRate:await evaluate('urlReview.context.sampleRate'),preset:'taurus-bass',edited,editReload:true,URLModified:true,savedEditsNotice:true,missingPatchRecovered:true,deniedPatchRecovered:true});
   await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:deny.identifier});
   console.log('Phase 7C native verification',rate,'Hz');
  }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
 }
}catch(error){let page;try{page=await evaluate(`({url:location.href,text:document.body.innerText.slice(0,600),focus:document.hasFocus(),active:document.activeElement?.outerHTML.slice(0,300)})`);}catch{page='unavailable';}failure={message:String(error),phase,page,events};throw error;
}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/settings-c-native.json',JSON.stringify({browser:version.Browser,app,buildEntry:(await(await fetch(app)).text()).match(/src="([^"]*\/js\/index-[^"]+)"/)?.[1],failure,rows},null,2)+'\n');await send('Page.navigate',{url:'about:blank'});ws.close();}
console.log(rows.length,'Phase 7C native cases');
