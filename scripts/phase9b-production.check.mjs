// Production HTTP CSP, PWA metadata and rendered audio checks; no application changes.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9271';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5224';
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
  if (m.id) { const p = pending.get(m.id); if(!p)return; pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial, timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},30000); pending.set(id, { resolve:v=>{clearTimeout(timer);resolve(v);}, reject:e=>{clearTimeout(timer);reject(e);} }); ws.send(JSON.stringify({ id, method, params })); });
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
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;urlReview.creationGesture=navigator.userActivation.isActive;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);this.meter=this.createAnalyser();this.meter.fftSize=4096;connect.call(this.meter,this.mute);urlReview.meter=this.meter;}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.meter:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){urlReview.filter=this;this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}

async function usableDialog() {
  await until(`(async()=>{const d=document.querySelector('[role="dialog"]');if(!d)return false;const a=d.getBoundingClientRect();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);const b=d.getBoundingClientRect();return d.isConnected&&a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&Number(getComputedStyle(d).opacity)>.99&&d.getAnimations({subtree:true}).every(a=>a.playState!=='running');})()`);
}
async function keyEvent(type,key,code,virtual,modifiers=0){await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,modifiers,...(key==='Enter'||key===' '?{text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '}: {})});}
async function key(key,code,virtual,modifiers=0){await keyEvent('keyDown',key,code,virtual,modifiers);await keyEvent('keyUp',key,code,virtual,modifiers);}
const resize=async(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});

const policy=JSON.parse(await fs.readFile('vercel.json','utf8')).headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
const securityLog=[],responseHeaders=[];
ws.addEventListener('message',async event=>{const m=JSON.parse(event.data);
 if(m.method==='Log.entryAdded')securityLog.push(m.params.entry.text);
 if(m.method==='Network.responseReceived'&&m.params.type==='Document')responseHeaders.push(m.params.response.headers);
 if(m.method==='Fetch.requestPaused'){
  const body=`window.policyProbe={};try{new Function('window.badEval=true')();policyProbe.evalBlocked=false;}catch(e){policyProbe.evalBlocked=e.name==='EvalError';}const s=document.createElement('script');s.textContent='window.badInline=true';document.head.append(s);policyProbe.finished=true;`;
  await send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/javascript'}],body:Buffer.from(body).toString('base64')});
 }
});
await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Log.enable');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
await send('Fetch.enable',{patterns:[{urlPattern:app+'/__phase9b_probe.js'}]});
const http=await fetch(app);assert.equal(http.status,200);assert.equal(http.headers.get('content-security-policy'),policy);assert.ok(!(await http.text()).match(/http-equiv="Content-Security-Policy"/i));
const origin=new URL(app).origin;await send('Storage.clearDataForOrigin',{origin,storageTypes:'all'});
try{for(const rate of [44100,48000,96000]){
 phase='CSP audio '+rate;const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:instrument(rate)+`localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));window.cspViolations=[];document.addEventListener('securitypolicyviolation',e=>cspViolations.push({directive:e.violatedDirective,blocked:e.blockedURI}));window.modules=[];const add=Worklet.prototype.addModule;Worklet.prototype.addModule=function(url,...args){modules.push(String(url));return add.call(this,url,...args);};window.port={id:'test',type:'input',state:'connected',onmidimessage:null};Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map([['test',port]]),onstatechange:null})}});`});
 try{
  await resize(1440,1000);await navigate(app+'/?filter_type=huovilainen&filter_contour=0&filter_mod_on=false&osc_mod_on=false&loudness_attack=0&loudness_sustain=10&osc1_enabled=true&osc2_enabled=false&osc3_enabled=false&effects_enabled=false');await ready();await power(rate);await until('!!port.onmidimessage');
  await evaluate(`port.onmidimessage({data:new Uint8Array([144,69,100])})`);
  // Capture the actual filter node through the registered processor instrumentation.
  const filtered=await evaluate(`(async()=>{const node=urlReview.filter;const wait=async()=>{const t=urlReview.context.currentTime+.4+4096/urlReview.context.sampleRate;while(urlReview.context.currentTime<t)await new Promise(r=>setTimeout(r,10));};const level=()=>{const a=new Float32Array(4096);urlReview.meter.getFloatTimeDomainData(a);if(!a.every(Number.isFinite))throw Error('nonfinite audio');return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);};node.port.postMessage({filterControls:{cutoff:5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait();const high=level();node.port.postMessage({filterControls:{cutoff:-5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait();return {high,low:level()};})()`);
  assert.ok(filtered.high>1e-5&&filtered.low<filtered.high*.5,'filtered audio, not pass-through '+JSON.stringify(filtered));
  assert.deepEqual(await evaluate('cspViolations'),[],'no CSP violations during app startup/audio');
  await evaluate(`new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/__phase9b_probe.js';s.onload=resolve;s.onerror=reject;document.head.append(s);})`);
  const blocked=await evaluate('({evalBlocked:policyProbe.evalBlocked,inlineBlocked:window.badInline!==true,finished:policyProbe.finished})');assert.ok(blocked.evalBlocked&&blocked.inlineBlocked&&blocked.finished);
  const permissions=await evaluate(`(()=>{const p=document.permissionsPolicy??document.featurePolicy;return {microphone:p.allowsFeature('microphone'),midi:p.allowsFeature('midi')};})()`);assert.ok(permissions.microphone&&permissions.midi);
  await until(`!!navigator.serviceWorker.controller`);const cached=await evaluate(`(async()=>{const names=await caches.keys(),cache=await caches.open(names.filter(n=>n.startsWith('minimoog-release-')).at(-1));return {names,htmlCsp:(await cache.match('/index.html')).headers.get('content-security-policy')};})()`);assert.equal(cached.htmlCsp,policy);
  const manifest=await send('Page.getAppManifest');assert.equal(manifest.errors.length,0);const install=await send('Page.getInstallabilityErrors');assert.deepEqual(install.installabilityErrors,[],'original 513px icon remains installable');
  rows.push({rate,actualRate:await evaluate('urlReview.context.sampleRate'),filtered,blocked,permissions,modules:await evaluate('modules'),cached,installabilityErrors:install.installabilityErrors});await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/phase9b-native.json',JSON.stringify({browser:version.Browser,rows,responseHeaders},null,2)+'\n');
 }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
}
console.log('audio rates passed');phase='frame ancestors';const {createServer}=await import('node:http');const parent=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Frame probe</title><iframe src="'+app+'/"></iframe>');});await new Promise(resolve=>parent.listen(0,'127.0.0.1',resolve));const port=parent.address().port;await send('Page.navigate',{url:'http://127.0.0.1:'+port+'/'});
const end=Date.now()+10000;while(!securityLog.some(s=>s.includes('frame-ancestors'))&&Date.now()<end)await wait(20);assert.ok(securityLog.some(s=>s.includes('frame-ancestors')),'actual browser refused framed app');rows.push({frameAncestorsBlocked:true,securityLog});parent.close();
console.log('framing blocked');phase='noscript';await send('Emulation.setScriptExecutionDisabled',{value:true});await send('Page.navigate',{url:app});let nodeId=0;const deadline=Date.now()+10000;while(!nodeId&&Date.now()<deadline){const tree=await send('DOM.getDocument');nodeId=(await send('DOM.querySelector',{nodeId:tree.root.nodeId,selector:'noscript p'})).nodeId;if(!nodeId)await wait(20);}assert.ok(nodeId,'noscript markup parsed with JavaScript disabled');const box=await send('DOM.getBoxModel',{nodeId});assert.ok(box.model.height>0);rows.push({noscriptVisible:true,height:box.model.height});await send('Emulation.setScriptExecutionDisabled',{value:false});
}catch(error){failure={message:String(error),phase,securityLog};throw error;}finally{await fs.writeFile(process.argv.find(x=>x.endsWith('.json'))??'/tmp/phase9b-native.json',JSON.stringify({browser:version.Browser,rows,failure,responseHeaders},null,2)+'\n');await send('Page.close');ws.close();}console.log(rows.length,'CSP/metadata records');
