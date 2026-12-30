// Unified notification production checks; trusted CDP input and simulated MIDI.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9271';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5280';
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
  // A full-height floating stack may cover Power; dismiss cards rather than
  // constraining their height or bypassing real hit testing.
  for(let i=0;i<8&&!(await hit('[role="button"][aria-label="Power Switch"]',false)).hit;i++){
   await pointer('[data-notification-id] button[aria-label^="Dismiss "]');
  }
  if (!(await evaluate(`urlReview.context?.state==='running'`))) await pointer('[role="button"][aria-label="Power Switch"]');
  await until(`urlReview.context?.state==='running' && urlReview.ready`);
  assert.equal(await evaluate('urlReview.context.sampleRate'), rate);
  assert.equal(await evaluate('urlReview.voices.length'), 3);
  assert.ok(await evaluate('urlReview.voices.every(o=>Number.isFinite(o.frequency.value)&&Number.isFinite(o.detune.value)) && urlReview.gains.every(g=>Number.isFinite(g.gain.value))'));
}
function instrument(rate) {
  return `window.urlReview={voices:[],gains:[],ready:false};const AC=AudioContext,connect=AudioNode.prototype.connect;
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;urlReview.creationGesture=navigator.userActivation.isActive;this.mute=this.createGain();this.mute.gain.value=0;this.meter=this.createAnalyser();this.meter.fftSize=4096;connect.call(this.meter,this.mute);connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.meter:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){urlReview.filter=this;this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}

async function usableDialog() {
  await until(`(async()=>{const d=document.querySelector('[role="dialog"]');if(!d)return false;const a=d.getBoundingClientRect();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);const b=d.getBoundingClientRect();return d.isConnected&&a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&Number(getComputedStyle(d).opacity)>.99&&d.getAnimations({subtree:true}).every(a=>a.playState!=='running');})()`);
}
async function keyEvent(type,key,code,virtual,modifiers=0){await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,modifiers,...(key==='Enter'||key===' '?{text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '}: {})});}
async function key(key,code,virtual,modifiers=0){await keyEvent('keyDown',key,code,virtual,modifiers);await keyEvent('keyUp',key,code,virtual,modifiers);}
const resize=async(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});

const notification=id=>'[data-notification-id="'+id+'"]';
const action=id=>'[data-notification-action="'+id+'"]';
const opener=id=>'[data-notification-open="'+id+'"]';
async function openDetails(id){await pointer(opener(id));await until(`!!document.querySelector('[data-notification-detail="${id}"]')`);}
const rms=()=>evaluate(`(()=>{const a=new Float32Array(4096);urlReview.context.meter.getFloatTimeDomainData(a);if(!a.every(Number.isFinite))throw Error('nonfinite audio');return Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length);})()`);
const fixture=rate=>instrument(rate)+`
if(sessionStorage.getItem('notification-rate')!=='${rate}'){localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));sessionStorage.setItem('notification-rate','${rate}');}
window.port={id:'test',name:'Test',type:'input',state:'connected',onmidimessage:null};window.access={inputs:new Map([['test',port]]),onstatechange:null};window.requests=0;
Object.defineProperty(navigator,'midi',{value:{requestAccess:()=>{requests++;if(requests===1)return Promise.reject(new Error('Test MIDI failure'));return new Promise(resolve=>window.allowMidi=()=>resolve(access));}}});
`;
try {
 for(const rate of [44100,48000,96000]){
  const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:fixture(rate)});
  try {
   phase='retry '+rate;await resize(1440,789);await navigate(app+'?v=1&main_volume=5');await ready();
   await until(`!!document.querySelector('${opener('midi-access')}')`);
   await openDetails('midi-access');await pointer(action('midi-access'));await until('!!window.allowMidi');
   assert.ok(await evaluate(`document.activeElement===document.querySelector('${action('midi-access')}')`));
   await evaluate('allowMidi()');await until('!!port.onmidimessage');
   await until(`document.querySelector('${notification('midi-access')}').textContent.includes('is ready')`);
   assert.ok(await evaluate(`document.activeElement===document.querySelector('${action('midi-access')}')`));
   await pointer('[aria-label="Close MIDI access details"]');await until(`!document.querySelector('[data-notification-detail]')`);
   await power(rate);
   const geometry=()=>evaluate(`(()=>{const r=document.querySelector('[data-testid="keyboard-container"]').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()`);
   const before=await geometry();
   phase='held notes '+rate;const c=await hit('[data-note="C4"]');assert.ok(c.hit);
   await send('Input.dispatchMouseEvent',{type:'mousePressed',x:c.x,y:c.y,button:'left',clickCount:1});
   await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);
   await wait(350);const high=await rms();assert.ok(high>1e-6);
   const focus=await evaluate('document.activeElement.dataset.note');
   await evaluate(`const p={id:'second',name:'Second',type:'input',state:'connected',onmidimessage:null};access.inputs.set(p.id,p);access.onstatechange({port:p});`);
   await wait(100);assert.equal(await evaluate(`!!document.querySelector('${notification('midi-connectivity')}')`),false);
   // A real graph-owner error publishes while the note stays held; Toast never owns the fallback.
   await evaluate(`if(typeof urlReview.filter.onprocessorerror!=='function')throw Error('missing filter error handler');urlReview.filter.onprocessorerror(new Event('processorerror'))`);
   await until(`!!document.querySelector('${notification('engine')}')`);
   assert.equal(await evaluate('document.activeElement.dataset.note'),focus);
   assert.ok(await evaluate(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`));
   const fallback=await rms();assert.ok(fallback>1e-6);
   assert.deepEqual(await geometry(),before,'notifications never displace keyboard geometry');
   await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:c.x,y:c.y,button:'left',clickCount:1});
   await until(`!!document.querySelector('${notification('midi-connectivity')}')`);
   await keyEvent('keyDown','a','KeyA',65);await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);
   await openDetails('engine');await keyEvent('keyUp','a','KeyA',65);await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);
   await key('s','KeyS',83);assert.equal(await evaluate(`!!document.querySelector('[data-note][aria-pressed="true"]')`),false,'dialog input does not play new QWERTY notes');
   await key('Escape','Escape',27);await until(`!document.querySelector('[data-notification-detail]')`);
   await evaluate(`port.onmidimessage({data:new Uint8Array([0x90,60,100])})`);
   await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);
   await openDetails('engine');await wait(150);
   assert.ok(await rms()>1e-6);assert.ok(await evaluate(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`));
   await key('Escape','Escape',27);await until(`!document.querySelector('[data-notification-detail]')`);
   assert.ok(await evaluate(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`));
   await evaluate(`port.onmidimessage({data:new Uint8Array([0x80,60,0])})`);
   await wait(5200);assert.equal(await evaluate(`!!document.querySelector('${notification('shared-link')}')`),false);
   phase='recovery '+rate;await pointer('[aria-label^="Notifications ("]');
   await until(`!!document.querySelector('${opener('shared-link')}')`);await openDetails('shared-link');
   const storage=await evaluate(`localStorage.getItem('minimoog:synth-settings')`);
   await evaluate(`localStorage.setItem('notification:canary','preserve')`);
   await pointer(action('shared-link'));await until(`!location.search&&document.readyState==='complete'`);await ready();
   assert.equal(await evaluate(`localStorage.getItem('minimoog:synth-settings')`),storage);
   assert.equal(await evaluate(`localStorage.getItem('notification:canary')`),'preserve');
   rows.push({rate,actualRate:rate,retryFocus:true,routineDeferred:true,errorDuringHeldNote:true,geometry:before,high,fallback,retainedSharedRecovery:true,preservedStorage:true,dialogPreservesHeldMidi:true,dialogQwertyRelease:true});
  } finally {await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
 }
 phase='onboarding primary focus';const tour=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));`});
 try {
  await resize(1440,789);await navigate(app);await until(`!!document.querySelector('[role="dialog"]')`);await usableDialog();
  assert.equal(await evaluate('document.activeElement.textContent'),'Next');
  assert.equal(await evaluate(`!!document.querySelector('[aria-label^="Notifications ("]')`),false);
  for(let i=0;i<8;i++){await key('Tab','Tab',9);assert.ok(await evaluate(`!!document.activeElement.closest('[role="dialog"]')`));}
  const last=await evaluate(`document.querySelectorAll('[aria-label^="Go to step "]').length`);
  await pointer('[aria-label="Go to step '+last+'"]');await usableDialog();
  assert.equal(await evaluate('document.activeElement.textContent'),'Get Started');
  await evaluate(`document.activeElement.dataset.testid='notification-tour-complete'`);
  await pointer('[data-testid="notification-tour-complete"]');await until(`urlReview.context?.state==='running'&&urlReview.ready&&!document.querySelector('[role="dialog"]')`);
  assert.ok(await evaluate('urlReview.creationGesture'));rows.push({onboardingPrimary:true,focusContainment:true,modalDeferral:true,trustedCompletion:true,actualRate:48000});
 }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:tour.identifier});}
 const layout=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));localStorage.setItem('notification:layout-canary','keep');`});
 try{for(const [width,height] of [[1440,789],[1366,768],[1280,720],[1024,768],[800,600],[1920,1080],[390,844]]){
  phase='layout '+width;await resize(width,height);await navigate(app+'?v=999');await until(`!!document.querySelector('${opener('shared-link')}')`);
  assert.equal(await evaluate(`!!document.querySelector('[role="dialog"]')`),false,'never open notification details automatically');
  assert.equal(await evaluate(`document.querySelectorAll('a[href="https://github.com/stevebarakat/minimoog"]').length`),1);
  const footerGitHub=await hit('a[href="https://github.com/stevebarakat/minimoog"]',false);assert.ok(footerGitHub.hit&&footerGitHub.visible);
  const bell=await hit('[data-notification-launcher]',false);assert.ok(bell.hit&&bell.visible&&bell.width===44&&bell.height>=44);
  const compact=await evaluate(`(()=>{const cards=[...document.querySelectorAll('[data-notification-id]')];return cards.map(c=>({height:c.getBoundingClientRect().height,buttons:c.querySelectorAll('button').length,inlineActions:c.querySelectorAll('[data-notification-action]').length,summaryWhiteSpace:getComputedStyle(c.querySelector('[data-notification-open] span span:last-child')).whiteSpace,icon:!!c.querySelector('svg[aria-hidden="true"]')}));})()`);
  assert.ok(compact.every(c=>c.height===80&&c.buttons===2&&!c.inlineActions&&c.summaryWhiteSpace==='nowrap'&&c.icon),'uniform compact cards');
  const stack=await evaluate(`(()=>{const v=document.querySelector('[data-notification-viewport]'),r=v.getBoundingClientRect();return {height:r.height,scrollHeight:v.scrollHeight,clientHeight:v.clientHeight,maxHeight:parseFloat(getComputedStyle(v).maxHeight),available:innerHeight-r.top-16};})()`);
  assert.ok(Math.abs(stack.maxHeight-stack.available)<2);assert.ok(stack.scrollHeight<=stack.clientHeight+1,'no premature scrolling');
  await pointer('[aria-label="Dismiss Shared settings link"]');await pointer('[data-notification-launcher]');
  assert.equal(await evaluate(`!!document.querySelector('[role="dialog"]')`),false,'bell reopens cards, not a dialog');
  if(width===1440||width===390){const shot=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile('/tmp/notification-card-'+width+'.png',Buffer.from(shot.data,'base64'));}
  await openDetails('shared-link');
  assert.ok(await evaluate(`document.querySelector('[data-notification-detail="shared-link"]').textContent.includes('No settings from this link were applied.')`));
  const rect=await hit(action('shared-link'));assert.ok(rect.hit&&rect.visible&&rect.height>=44);
  for(let i=0;i<6;i++){await key('Tab','Tab',9);assert.ok(await evaluate(`!!document.activeElement.closest('[data-notification-detail]')`),'dialog focus containment');}
  if(width<=760)assert.equal(await evaluate('!!urlReview.context'),false);
  if(width===1440||width===390){const shot=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile('/tmp/notification-dialog-'+width+'.png',Buffer.from(shot.data,'base64'));}
  await key('Escape','Escape',27);await until(`!document.querySelector('[data-notification-detail]')`);
  await until(`document.activeElement===document.querySelector('${opener('shared-link')}')`);
  await key('Enter','Enter',13);await until(`!!document.querySelector('[data-notification-detail]')`);
  for(let i=0;i<6&&!await evaluate(`document.activeElement===document.querySelector('${action('shared-link')}')`);i++)await key('Tab','Tab',9);
  assert.ok(await evaluate(`document.activeElement===document.querySelector('${action('shared-link')}')`));
  await key('Enter','Enter',13);await until(`!location.search`);
  assert.equal(await evaluate(`localStorage.getItem('notification:layout-canary')`),'keep');
  rows.push({width,height,physicalHit:true,keyboardRecovery:true,actionHeight:rect.height,unsupportedNoAudio:width<=760,compact,dialogFocusContainment:true,escapeRestoresCard:true,keyboardOpensDialog:true,retainedRecoveryAfterDismiss:true,singleVisibleFooterGitHub:true,stack});
 }
  phase='genuine short-viewport overflow';await resize(390,130);await navigate(app+'?v=999');await until(`!!document.querySelector('${opener('shared-link')}')`);
  const overflow=await evaluate(`(()=>{const v=document.querySelector('[data-notification-viewport]'),r=v.getBoundingClientRect();v.scrollTop=0;return {clientHeight:v.clientHeight,scrollHeight:v.scrollHeight,x:r.x+20,y:r.y+20,bottom:r.bottom};})()`);
  assert.ok(overflow.scrollHeight>overflow.clientHeight&&overflow.bottom<=114);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:overflow.x,y:overflow.y});await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:overflow.x,y:overflow.y,deltaX:0,deltaY:200});
  await until(`document.querySelector('[data-notification-viewport]').scrollTop>0`);
  rows.push({width:390,height:130,genuineOverflow:true,trustedScrolling:true,...overflow});
 }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:layout.identifier});await resize(1440,789);}
}catch(error){failure={phase,message:String(error)};throw error;}finally{
 let entry;try{entry=await evaluate(`[...document.scripts].map(s=>s.src).find(s=>s.includes('/js/index-'))`);}catch{entry='unavailable';}
 await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/notifications-native.json',JSON.stringify({browser:version.Browser,entry,rows,failure},null,2)+'\n');
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));
 await Promise.race([send('Page.close'),closed]);ws.close();
}
console.log(rows.length,'notification browser cases');
