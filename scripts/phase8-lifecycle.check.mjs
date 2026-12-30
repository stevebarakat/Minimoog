// Phase 8 production viewport, initialization and simulated MIDI lifecycle; trusted CDP input.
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
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.mute:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});
const resize=async width=>send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
try{for(const rate of [44100,48000,96000]){const i=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)+`window.midiRequests=0;window.port={id:'test',name:'Test',type:'input',state:'connected',onmidimessage:null};window.access={inputs:new Map([['test',port]]),onstatechange:null};Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>{midiRequests++;return access;}}});localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));`});
try{phase='unsupported startup';await resize(760);await navigate(app);await until(`document.body.innerText.includes('screens wider than 760px')`);await pointer('h1');await evaluate(`window.dispatchEvent(new Event('onboarding-completed'))`);assert.equal(await evaluate('!!urlReview.context'),false);assert.equal(await evaluate('midiRequests'),0);
await resize(761);await ready();await power(rate);await until('!!port.onmidimessage');await evaluate(`window.firstContext=urlReview.context;window.oldMidi=port.onmidimessage;port.onmidimessage({data:new Uint8Array([144,60,100])})`);await until(`document.querySelector('[data-testid="key-C4"]').getAttribute('aria-pressed')==='true'`);
await resize(760);await until(`urlReview.context.state==='suspended'&&!port.onmidimessage&&!document.querySelector('[data-testid="power-button"]')`);await evaluate(`oldMidi({data:new Uint8Array([144,64,100])})`);
await resize(1024);await ready();assert.equal(await evaluate('urlReview.context.state'),'suspended');assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="key-"][aria-pressed="true"]').length`),0);await power(rate);assert.ok(await evaluate('urlReview.context===firstContext'));assert.equal(await evaluate('urlReview.voices.length'),3);await until('!!port.onmidimessage');await evaluate(`port.onmidimessage({data:new Uint8Array([144,64,100])})`);await until(`document.querySelector('[data-testid="key-E4"]').getAttribute('aria-pressed')==='true'`);await evaluate(`port.onmidimessage({data:new Uint8Array([128,64,0])})`);
phase='disconnect feedback';await evaluate(`access.inputs.delete('test');port.state='disconnected';access.onstatechange({port})`);await until(`document.querySelector('[data-notification-id="midi-connectivity"]')?.textContent.includes('disconnected')`);
rows.push({rate,actualRate:await evaluate('urlReview.context.sampleRate'),unsupportedColdStart:true,retiredHeldMidi:true,noReplay:true,contextReused:true,normalReturn:true,status:await evaluate(`document.querySelector('[data-notification-id="midi-connectivity"]').textContent`)});
phase='pending initialization and MIDI retry';
await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:i.identifier});delete i.identifier;
const race=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)+`localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));
const add=Worklet.prototype.addModule;Worklet.prototype.addModule=function(url,...args){if(String(url).includes('modulation-monitor'))return new Promise(resolve=>window.finishInit=()=>resolve(add.call(this,url,...args)));return add.call(this,url,...args);};
window.retryPort={id:'retry',type:'input',state:'connected',onmidimessage:null};window.retryAccess={inputs:new Map([['retry',retryPort]]),onstatechange:null};window.requests=0;Object.defineProperty(navigator,'midi',{value:{requestAccess:()=>{requests++;if(requests===1)return Promise.reject(new Error('test failure'));return new Promise(resolve=>window.allowMidi=()=>resolve(retryAccess));}}});`});
try{await resize(1024);await navigate(app);await ready();await until(`!!document.querySelector('[data-notification-open="midi-access"]')`);await pointer('[data-notification-open="midi-access"]');await pointer('[data-notification-action="midi-access"]');await until('!!window.allowMidi');await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('Connecting')`);await evaluate('allowMidi()');await until('!!retryPort.onmidimessage');await until(`document.querySelector('[data-notification-id="midi-access"]').textContent.includes('is ready')`);
await pointer('[aria-label="Close MIDI access details"]');await pointer('[role="button"][aria-label="Power Switch"]');await until('!!window.finishInit');await resize(760);await until(`!document.querySelector('[data-testid="power-button"]')`);await evaluate('finishInit()');await until(`urlReview.context.state==='suspended'`);await resize(1024);await ready();assert.equal(await evaluate('urlReview.context.state'),'suspended');await evaluate('delete window.finishInit;Worklet.prototype.addModule=add');await power(rate);rows.push({rate,actualRate:await evaluate('urlReview.context.sampleRate'),pendingInitializationSuspended:true,retryFeedback:true});
}finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:race.identifier});}
}finally{if(i.identifier)await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:i.identifier});}}
}catch(error){failure={message:String(error),phase};throw error;}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/phase8.json',JSON.stringify({browser:version.Browser,rows,failure},null,2)+'\n');await send('Page.navigate',{url:'about:blank'});ws.close();}console.log(rows.length,'viewport lifecycle checks');
