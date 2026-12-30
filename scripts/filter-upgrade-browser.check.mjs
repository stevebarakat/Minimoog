// Paired with isolated old/new release servers; no production service worker changes.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const delayMode=process.argv.includes('--delay');
const securityMode=process.env.SECURITY_CHECK==='1';
const expectedCsp=securityMode?JSON.parse(await fs.readFile('vercel.json','utf8')).headers[0].headers.find(h=>h.key==='Content-Security-Policy').value:null;
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9261';
const target=await(await fetch(endpoint+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params,...(sessionId?{sessionId}:{})}));});
async function evaluate(f,arg){const r=await send('Runtime.evaluate',{expression:`(${f.toString()})(${JSON.stringify(arg)})`,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;}
const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
 localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));window.upgradeProbe={urls:[],ready:false,names:[]};
 const Native=AudioContext,connect=AudioNode.prototype.connect;
 window.AudioContext=class extends Native{constructor(o){super({...o,sampleRate:48000});upgradeProbe.context=this;upgradeProbe.meter=this.createAnalyser();upgradeProbe.meter.fftSize=4096;const mute=this.createGain();mute.gain.value=0;connect.call(upgradeProbe.meter,mute);connect.call(mute,this.destination);}};
 AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?upgradeProbe.meter:t,...r);};
 const add=Worklet.prototype.addModule;Worklet.prototype.addModule=function(url,...r){upgradeProbe.urls.push(String(url));return add.call(this,url,...r);};
 const WorkletNode=AudioWorkletNode;window.AudioWorkletNode=class extends WorkletNode{constructor(...a){super(...a);upgradeProbe.names.push(a[1]);if(a[1]==='delay-processor'){upgradeProbe.delay=this;upgradeProbe.delayMeter=this.context.createAnalyser();upgradeProbe.delayMeter.fftSize=4096;connect.call(this,upgradeProbe.delayMeter);}if(String(a[1]).includes('huovilainen')){upgradeProbe.node=this;this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')upgradeProbe.ready=true;});this.port.start();}}};
`});
const waitPage=()=>evaluate(async()=>{const end=performance.now()+15000;while(!document.querySelector('[data-testid="power-button"]')){if(performance.now()>end)throw Error('DOM timeout');await new Promise(r=>setTimeout(r,10));}return true;});
const rows=[];
try{
 await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Network.enable');
 const ports=(process.env.UPGRADE_PORTS??'5198,5199').split(',').map(Number);
 for(const port of ports){
  const origin='http://localhost:'+port;if(securityMode)await fetch(origin+'/__reset',{method:'POST'});await send('Storage.clearDataForOrigin',{origin,storageTypes:'all'});await send('Page.navigate',{url:origin});await new Promise(r=>setTimeout(r,300));await waitPage();
  await evaluate(async old=>{
   await navigator.serviceWorker.ready;const end=performance.now()+15000;while(!navigator.serviceWorker.controller){if(performance.now()>end)throw Error('old control timeout');await new Promise(r=>setTimeout(r,10));}
   const names=await caches.keys();const cache=await caches.open(old.legacy?'minimoog-audio-v1':names.filter(n=>n.startsWith('minimoog-release-')).at(-1));
   for(const path of [old.path,old.path+'?v='+old.version])await cache.put(path,new Response(old.bytes,{headers:{'Content-Type':'application/javascript'}}));
  },{legacy:port===ports[1],path:delayMode?'/audio/audio-processors/delay-processor.js':'/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js',version:delayMode?createHash('sha256').update(await fs.readFile('scripts/fixtures/historical-delay-processor.txt')).digest('hex').slice(0,16):(process.env.HISTORICAL_VERSION??createHash('sha256').update(await fs.readFile('scripts/fixtures/historical-huovilainen-basic.txt')).digest('hex').slice(0,16)),bytes:await fs.readFile(delayMode?'scripts/fixtures/historical-delay-processor.txt':'scripts/fixtures/historical-huovilainen-basic.txt','utf8')});
  // Wait for the second OLD application to finish loading before switching the deployment.
  const second=await send('Target.createTarget',{url:origin});
  const attached=await send('Target.attachToTarget',{targetId:second.targetId,flatten:true});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false},attached.sessionId);
  const oldWindow=await send('Runtime.evaluate',{expression:`(async()=>{const end=performance.now()+15000;while(!document.querySelector('[data-testid="power-button"]')){if(performance.now()>end)throw Error('old window DOM timeout');await new Promise(r=>setTimeout(r,10));}await new Promise(r=>setTimeout(r,100));document.documentElement.dataset.oldRelease='true';return [...document.scripts].map(s=>s.src)})()`,awaitPromise:true,returnByValue:true},attached.sessionId);
  if(oldWindow.exceptionDetails)throw Error('old application did not finish loading');
  const failedInstall=await evaluate(async()=>{
   const reg=await navigator.serviceWorker.getRegistration(),old=reg.active;
   await fetch('/__switch',{method:'POST'});await fetch('/__fail',{method:'POST'});await reg.update();
   const until=async f=>{const end=performance.now()+20000;while(!f()){if(performance.now()>end)throw Error('worker state timeout');await new Promise(r=>setTimeout(r,10));}};
   await until(()=>!reg.installing);
   if(reg.waiting||reg.active!==old)throw Error('failed update replaced active worker');
   await fetch('/__unfail',{method:'POST'});await reg.update();await until(()=>reg.waiting);
   return {oldActivePreserved:true,failedInstallRejected:true};
  });
  // Exercise the current notification's dismissal/recovery before accepting.
  const notificationUpdate=await evaluate(()=>!!document.querySelector('[data-notification-action="app-update"], [data-notification-open="app-update"]'));
  if(notificationUpdate){
   await evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();window.waitingBeforeDismiss=r.waiting;window.controllerBeforeDismiss=navigator.serviceWorker.controller;});
   for(const selector of ['[aria-label="Dismiss Update available"]','[aria-label^="Notifications ("]']){
    const point=await evaluate(selector=>{const b=document.querySelector(selector);b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!b.contains(document.elementFromPoint(x,y)))throw Error('notification action obstructed');return{x,y};},selector);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    const intact=await evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return r.waiting===waitingBeforeDismiss&&navigator.serviceWorker.controller===controllerBeforeDismiss;});
    if(!intact)throw Error('notification dismissal/open activated an update');
   }
  }
  // The compact card opens its dialog; historical inline actions remain supported.
  if(await evaluate(()=>!!document.querySelector('[data-notification-open="app-update"]'))){
   const point=await evaluate(()=>{const b=document.querySelector('[data-notification-open="app-update"]'),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!b.contains(document.elementFromPoint(x,y)))throw Error('update card obstructed');return{x,y};});
   for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  }
  // Accept through the real application UI, never by directly activating its worker.
  const accept=await evaluate(async()=>{
   const end=performance.now()+15000;
   let button;
   while(!(button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Update and reload'))){
    if(performance.now()>end)throw Error('update action unavailable');await new Promise(r=>setTimeout(r,20));
   }
   button.scrollIntoView({block:'nearest'});const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   if(document.elementFromPoint(x,y)!==button)throw Error('update action obstructed');return {x,y};
  });
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...accept,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...accept,button:'left',clickCount:1});
  await new Promise(r=>setTimeout(r,1200));await waitPage();
  const other=await send('Runtime.evaluate',{expression:'[...document.scripts].map(s=>s.src)',returnByValue:true},attached.sessionId);
  const current=await evaluate(()=>[...document.scripts].map(s=>s.src));
  const index=current.find(s=>s.includes('/js/index-'));
  if(securityMode){
   const check=`(async()=>{const end=performance.now()+15000;while(document.documentElement.dataset.oldRelease==='true'||!document.querySelector('link[rel="canonical"]')){if(performance.now()>end)throw Error('metadata document reload timeout');await new Promise(r=>setTimeout(r,20));}return {oldDocumentRetired:!document.documentElement.dataset.oldRelease,canonical:document.querySelector('link[rel="canonical"]').href,meta:!!document.querySelector('meta[http-equiv="Content-Security-Policy"]')};})()`;
   const proof=await send('Runtime.evaluate',{expression:check,awaitPromise:true,returnByValue:true},attached.sessionId);
   if(proof.exceptionDetails||!proof.result.value.oldDocumentRetired||proof.result.value.canonical!=='https://www.minimoog.app/'||proof.result.value.meta)throw Error('old window did not load new metadata document');
  }else if(!other.result.value.includes(index)||oldWindow.result.value.includes(index))throw Error('old window did not reload to new release');
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await send('Page.navigate',{url:origin+'/?filter_type=huovilainen&filter_contour=0&filter_mod_on=false&osc_mod_on=false&loudness_attack=0&loudness_sustain=10&osc1_enabled=true&osc2_enabled=false&osc3_enabled=false&effects_enabled=false'+(delayMode?'&delay_enabled=true&delay_mix=10&delay_time=10&delay_feedback=0':'')});
  await new Promise(r=>setTimeout(r,500));await waitPage();
  const result=await evaluate(async delayMode=>{
   const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async f=>{const end=performance.now()+20000;while(!f()){if(performance.now()>end)throw Error('audio ready timeout');await wait(10);}};
   document.querySelector('[data-testid="power-button"]').click();await until(()=>upgradeProbe.ready);
   const p=upgradeProbe;const key=document.querySelector('[data-testid="key-C4"]');key.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1}));
   const level=()=>{const a=new Float32Array(p.meter.fftSize);p.meter.getFloatTimeDomainData(a);if(!a.every(Number.isFinite))throw Error('nonfinite offline audio');return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);};
   p.node.port.postMessage({filterControls:{cutoff:5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait(500);const high=level();
   p.node.port.postMessage({filterControls:{cutoff:-5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait(500);const low=level();
   if(!(high>1e-5&&low<high*.5))throw Error(JSON.stringify({high,low}));
   const url=p.urls.find(u=>u.includes('/huovilainen-worklet-processor.js?v='));if(!url||!p.names.includes('huovilainen-worklet-processor-optimized'))throw Error('wrong processor');
   const bytes=await(await fetch(url)).text();if(!bytes.includes('exports.setSampleRate(sampleRate)')||!bytes.includes('huovilainen-worklet-processor-optimized'))throw Error('stale basic bytes');
   let delayEvidence=null;if(delayMode){if(!p.delay)throw Error('delay unavailable');p.delay.parameters.get('delayTime').setValueAtTime(2,p.context.currentTime);p.delay.parameters.get('feedback').setValueAtTime(0,p.context.currentTime);p.delay.parameters.get('wetLevel').setValueAtTime(1,p.context.currentTime);p.delay.parameters.get('dryLevel').setValueAtTime(0,p.context.currentTime);p.node.port.postMessage({filterControls:{cutoff:5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait(2300);const a=new Float32Array(4096);p.delayMeter.getFloatTimeDomainData(a);const rms=Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);if(!a.every(Number.isFinite)||!(rms>1e-6))throw Error('offline 2s delay');const delayUrl=p.urls.find(u=>u.includes('/delay-processor.js?v=')),text=await(await fetch(delayUrl)).text();if(!text.includes('Math.ceil(sampleRate * 2)')||!text.includes('Number.isFinite(currentDelayTime)'))throw Error('old delay bytes');delayEvidence={url:delayUrl,rms,seconds:2,finite:true};}const cachesNow=await caches.keys();return {actualRate:p.context.sampleRate,high,low,url,registration:p.names,ready:p.ready,caches:cachesNow,offline:true,delayEvidence};
  },delayMode);
  const security=securityMode?await evaluate(async expected=>{
   const response=await fetch('/index.html');const policy=response.headers.get('content-security-policy');
   if(policy!==expected||document.querySelector('meta[http-equiv="Content-Security-Policy"]'))throw Error('offline HTML policy drift');
   return {offlineCsp:policy,noMeta:true};
  },expectedCsp):null;
  rows.push({security,origin,legacy:port===ports[1],...failedInstall,notificationUpdateDismissalVerified:notificationUpdate,oldWindowReloaded:true,...result});
  await send('Target.closeTarget',{targetId:second.targetId});
  await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 }
}finally{await fs.writeFile(process.argv[2]??'/tmp/filter-upgrade-native.json',JSON.stringify(rows,null,2));await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});await send('Page.close');ws.close();}
console.log(JSON.stringify(rows,null,2));
