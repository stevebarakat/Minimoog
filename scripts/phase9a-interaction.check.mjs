// Phase 9A production interaction, focus and dialog checks; trusted CDP input.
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
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;urlReview.creationGesture=navigator.userActivation.isActive;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.mute:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}

async function usableDialog() {
  await until(`(async()=>{const d=document.querySelector('[role="dialog"]');if(!d)return false;const a=d.getBoundingClientRect();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);const b=d.getBoundingClientRect();return d.isConnected&&a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&Number(getComputedStyle(d).opacity)>.99&&d.getAnimations({subtree:true}).every(a=>a.playState!=='running');})()`);
}
async function keyEvent(type,key,code,virtual,modifiers=0){await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,modifiers,...(key==='Enter'||key===' '?{text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '}: {})});}
async function key(key,code,virtual,modifiers=0){await keyEvent('keyDown',key,code,virtual,modifiers);await keyEvent('keyUp',key,code,virtual,modifiers);}
const resize=async(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});
try{for(const rate of [44100,48000,96000]){
 const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));window.port={id:'test',name:'Test',type:'input',state:'connected',onmidimessage:null};window.access={inputs:new Map([['test',port]]),onstatechange:null};window.requests=0;Object.defineProperty(navigator,'midi',{value:{requestAccess:()=>{requests++;if(requests===1)return Promise.reject(new Error('Test MIDI failure'));return new Promise(resolve=>window.allowMidi=()=>resolve(access));}}});`});
 try{
  phase='onboarding '+rate;await resize(1440,789);await navigate(app);await until(`!!document.querySelector('[role="dialog"]') && document.activeElement.textContent==='Next'`);
  await usableDialog();assert.equal(await evaluate('!!urlReview.context'),false);
  const bounds=await hit('[role="dialog"]');assert.ok(bounds.visible);
  const count=await evaluate(`document.querySelectorAll('[role="dialog"] button,[role="dialog"] input').length`);
  for(let n=0;n<count+2;n++){await key('Tab','Tab',9);assert.ok(await evaluate(`!!document.activeElement.closest('[role="dialog"]')`),'forward focus containment');}
  await key('Tab','Tab',9,8);assert.ok(await evaluate(`!!document.activeElement.closest('[role="dialog"]')`),'reverse focus containment');
  await key('Escape','Escape',27);await until(`!document.querySelector('[role="dialog"]')&&urlReview.context?.state==='running'&&urlReview.ready`);
  assert.ok(await evaluate('urlReview.creationGesture'),'prior Tab input supplied activation before Escape');await until(`document.activeElement?.contains(document.querySelector('[data-testid="power-button"]'))`);assert.equal(await evaluate('urlReview.context.sampleRate'),rate);
  phase='MIDI toolbar '+rate;await until(`!!document.querySelector('[data-notification-open="midi-access"]')`);
  assert.ok(await evaluate(`document.querySelector('[data-notification-id="midi-access"]').closest('[data-notification-viewport]')!==null`));
  await pointer('[data-notification-open="midi-access"]');await pointer('[data-notification-action="midi-access"]');await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('Connecting')&&!!window.allowMidi`);
  assert.ok(await evaluate(`document.activeElement===document.querySelector('[data-notification-action="midi-access"]')`));await evaluate('allowMidi()');await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('is ready')`);
  assert.ok(await evaluate(`document.activeElement===document.querySelector('[data-notification-action="midi-access"]')`));
  await key('Enter','Enter',13);await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('Connecting')`);assert.ok(await evaluate(`document.activeElement===document.querySelector('[data-notification-action="midi-access"]')`));await evaluate('allowMidi()');await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('is ready')`);
  await pointer('[aria-label="Close MIDI access details"]');
  phase='captured wheels '+rate;
  const wheel=await hit('#pitch');await send('Input.dispatchMouseEvent',{type:'mousePressed',x:wheel.x,y:wheel.y,button:'left',clickCount:1});
  assert.ok(await evaluate(`document.querySelector('#pitch').hasPointerCapture(1)`));
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:wheel.x+150,y:wheel.y-180,button:'left',buttons:1});assert.equal(await evaluate(`Number(document.querySelector('#pitch').getAttribute('aria-valuenow'))`),100);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:wheel.x+150,y:wheel.y-180,button:'left',clickCount:1});await until(`Number(document.querySelector('#pitch').getAttribute('aria-valuenow'))===50`);
  phase='keyboard notes '+rate;
  await evaluate(`document.querySelector('[data-note="C4"]').focus()`);await keyEvent('keyDown','Enter','Enter',13);await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);await keyEvent('keyUp','Enter','Enter',13);await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);
  await evaluate(`document.querySelector('[data-note="C#4"]').focus()`);await keyEvent('keyDown',' ','Space',32);await until(`document.querySelector('[data-note="C#4"]').getAttribute('aria-pressed')==='true'`);await keyEvent('keyUp',' ','Space',32);await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);
  phase='captured key slide '+rate;
  const c=await hit('[data-note="C4"]'),d=await hit('[data-note="D4"]');await send('Input.dispatchMouseEvent',{type:'mousePressed',x:c.x,y:c.y,button:'left',clickCount:1});await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:d.x,y:d.y,button:'left',buttons:1});await until(`document.querySelector('[data-note="D4"]').getAttribute('aria-pressed')==='true'`);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:10,y:10,button:'left',clickCount:1});await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);
  phase='held pointer across power '+rate;
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:c.x,y:c.y,button:'left',clickCount:1});await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);await evaluate(`document.querySelector('[data-testid="power-button"]').closest('label').focus()`);await key(' ','Space',32);await until(`urlReview.context.state==='suspended'`);assert.ok(await evaluate(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`),'held pointer preserved through ordinary power-off');await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:10,y:10,button:'left',clickCount:1});await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);await power(rate);
  phase='touch cancellation '+rate;await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await evaluate(`port.onmidimessage({data:new Uint8Array([144,67,100])})`);await until(`document.querySelector('[data-note="G4"]').getAttribute('aria-pressed')==='true'`);await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:c.x,y:c.y,id:2}]});await until(`document.querySelector('[data-note="C4"]').getAttribute('aria-pressed')==='true'`);await send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await until(`document.querySelector('[data-note="G4"]').getAttribute('aria-pressed')==='true'`);await evaluate(`port.onmidimessage({data:new Uint8Array([128,67,0])})`);await until(`!document.querySelector('[data-note][aria-pressed="true"]')`);
  rows.push({rate,actualRate:await evaluate('urlReview.context.sampleRate'),dialogFocusTrap:true,escapeAfterPriorTabActivity:true,focusRestored:true,toolbarRetryFocus:true,wheelCaptureAndCenter:true,keyboardActivation:true,capturedSlideRelease:true,offTimePointerRelease:true,touchCancelMidiHandback:true});
 }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
}
phase='trusted completion';await resize(1366,768);const completion=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map(),onstatechange:null})}});`});
try{await navigate(app);await until(`!!document.querySelector('[role="dialog"] h3')`);await usableDialog();const last=await evaluate(`document.querySelectorAll('[aria-label^="Go to step "]').length`);await pointer('[aria-label="Go to step '+last+'"]');await until(`Array.from(document.querySelectorAll('[role="dialog"] button')).some(b=>b.textContent==='Get Started')`);await usableDialog();await until(`(()=>{const r=document.querySelector('[role="dialog"]').getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<2;})()`);const finalPosition=await hit('[role="dialog"]',false);const finalViewport=await evaluate('({width:innerWidth,height:innerHeight})');assert.ok(Math.abs(finalPosition.x-finalViewport.width/2)<2,'final dialog uses the actual viewport center');assert.equal(await evaluate('!!urlReview.context'),false);await evaluate(`Array.from(document.querySelectorAll('[role="dialog"] button')).find(b=>b.textContent==='Get Started').dataset.testid='tour-complete'`);await pointer('[data-testid="tour-complete"]');await until(`urlReview.context?.state==='running'&&urlReview.ready&&!document.querySelector('[role="dialog"]')`);assert.ok(await evaluate('urlReview.creationGesture'));rows.push({rate:48000,trustedGetStarted:true,gestureInitialization:true,finalPosition,finalViewport});}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:completion.identifier});}
phase='Escape without prior activation';const escape=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map(),onstatechange:null})}});`});
try{await navigate(app);await until(`!!document.querySelector('[role="dialog"] h3')`);await usableDialog();const before=await evaluate('navigator.userActivation.isActive');assert.equal(before,false);await key('Escape','Escape',27);await until(`!document.querySelector('[role="dialog"]')&&!!urlReview.context`);const after=await evaluate('navigator.userActivation.isActive'),stateAfterEscape=await evaluate('urlReview.context.state');assert.equal(after,false,'Escape alone does not activate the browser');assert.equal(await evaluate('urlReview.creationGesture'),false);await power(48000);rows.push({rate:48000,escapeAlone:{before,after,stateAfterEscape},subsequentPowerOperation:true});}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:escape.identifier});}
phase='unsupported layout';await resize(760,844);const unsupported=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:true,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));`});
try{await navigate(app);await until(`document.body.innerText.includes('screens wider than 760px')&&JSON.parse(localStorage.getItem('minimoog:options')).onboardingVisible`);await pointer('h1');await key('Escape','Escape',27);assert.equal(await evaluate('!!urlReview.context'),false);assert.equal(await evaluate(`!!document.querySelector('[role="dialog"]')`),false);rows.push({unsupported760:true,noAudio:true,noDialog:true});}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:unsupported.identifier});}
phase='compact shared-link recovery';
const layout=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(48000)+`if(location.search){localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));localStorage.setItem('phase9a:canary','preserve');}`});
try{for(const [width,height]of [[1440,789],[1366,768],[1280,720],[1024,768],[800,600],[1920,1080],[390,844]]){
 await resize(width,height);await navigate(app+'?v=999');await until(`!!document.querySelector('[data-notification-open="shared-link"]')`);
 const measure=await evaluate(`(()=>{const a=document.querySelector('[data-notification-id="shared-link"]'),b=a.querySelector('[data-notification-open]');return {height:a.getBoundingClientRect().height,font:getComputedStyle(a).fontSize,buttonHeight:b.getBoundingClientRect().height};})()`);assert.equal(measure.height,80);assert.ok(parseFloat(measure.font)>=14);assert.ok(measure.buttonHeight>=44);
 await pointer('[data-notification-open="shared-link"]');
 const stored=await evaluate(`localStorage.getItem('minimoog:synth-settings')`);await pointer('[data-notification-action="shared-link"]');await until(`!location.search`);assert.equal(await evaluate(`localStorage.getItem('minimoog:synth-settings')`),stored);assert.equal(await evaluate(`localStorage.getItem('phase9a:canary')`),'preserve');rows.push({viewportWidth:width,viewportHeight:height,sharedLinkRecovery:true,...measure});
}}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:layout.identifier});}
}catch(error){failure={message:String(error),phase};throw error;}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/phase9a.json',JSON.stringify({browser:version.Browser,rows,failure},null,2)+'\n');await send('Page.close');ws.close();}console.log(rows.length,'interaction checks');
