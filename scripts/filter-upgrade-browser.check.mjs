// Paired with isolated old/new release servers; no production service worker changes.
import fs from 'node:fs/promises';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9261';
const target=(await(await fetch(endpoint+'/json')).json()).find(t=>t.type==='page');
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params,...(sessionId?{sessionId}:{})}));});
async function evaluate(f,arg){const r=await send('Runtime.evaluate',{expression:`(${f.toString()})(${JSON.stringify(arg)})`,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;}
const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
 localStorage.clear();window.upgradeProbe={urls:[],ready:false,names:[]};
 const Native=AudioContext,connect=AudioNode.prototype.connect;
 window.AudioContext=class extends Native{constructor(o){super({...o,sampleRate:48000});upgradeProbe.context=this;upgradeProbe.meter=this.createAnalyser();upgradeProbe.meter.fftSize=4096;const mute=this.createGain();mute.gain.value=0;connect.call(upgradeProbe.meter,mute);connect.call(mute,this.destination);}};
 AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?upgradeProbe.meter:t,...r);};
 const add=Worklet.prototype.addModule;Worklet.prototype.addModule=function(url,...r){upgradeProbe.urls.push(String(url));return add.call(this,url,...r);};
 const WorkletNode=AudioWorkletNode;window.AudioWorkletNode=class extends WorkletNode{constructor(...a){super(...a);upgradeProbe.names.push(a[1]);if(String(a[1]).includes('huovilainen')){upgradeProbe.node=this;this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')upgradeProbe.ready=true;});this.port.start();}}};
`});
const waitPage=()=>evaluate(async()=>{const end=performance.now()+15000;while(!document.querySelector('[data-testid="power-button"]')){if(performance.now()>end)throw Error('DOM timeout');await new Promise(r=>setTimeout(r,10));}return true;});
const rows=[];
try{
 await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Network.enable');
 for(const port of [5198,5199]){
  const origin='http://localhost:'+port;await send('Storage.clearDataForOrigin',{origin,storageTypes:'all'});await send('Page.navigate',{url:origin});await new Promise(r=>setTimeout(r,300));await waitPage();
  await evaluate(async old=>{
   await navigator.serviceWorker.ready;const end=performance.now()+15000;while(!navigator.serviceWorker.controller){if(performance.now()>end)throw Error('old control timeout');await new Promise(r=>setTimeout(r,10));}
   const names=await caches.keys();const cache=await caches.open(old.legacy?'minimoog-audio-v1':names.filter(n=>n.startsWith('minimoog-release-')).at(-1));
   for(const path of ['/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js','/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js?v='+old.version])await cache.put(path,new Response(old.bytes,{headers:{'Content-Type':'application/javascript'}}));
  },{legacy:port===5199,version:process.env.HISTORICAL_VERSION,bytes:await fs.readFile('scripts/fixtures/historical-huovilainen-basic.txt','utf8')});
  // Wait for the second OLD application to finish loading before switching the deployment.
  const second=await send('Target.createTarget',{url:origin});
  const attached=await send('Target.attachToTarget',{targetId:second.targetId,flatten:true});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false},attached.sessionId);
  const oldWindow=await send('Runtime.evaluate',{expression:`(async()=>{const end=performance.now()+15000;while(!document.querySelector('[data-testid="power-button"]')){if(performance.now()>end)throw Error('old window DOM timeout');await new Promise(r=>setTimeout(r,10));}await new Promise(r=>setTimeout(r,100));return [...document.scripts].map(s=>s.src)})()`,awaitPromise:true,returnByValue:true},attached.sessionId);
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
  // The app reloads after explicit controller acceptance; evaluation can be destroyed by that reload.
  await evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();r.waiting.postMessage({type:'ACTIVATE_UPDATE'});return true;});
  await new Promise(r=>setTimeout(r,1200));await waitPage();
  const other=await send('Runtime.evaluate',{expression:'[...document.scripts].map(s=>s.src)',returnByValue:true},attached.sessionId);
  const current=await evaluate(()=>[...document.scripts].map(s=>s.src));
  const index=current.find(s=>s.includes('/js/index-'));
  if(!other.result.value.includes(index)||oldWindow.result.value.includes(index))throw Error('old window did not reload to new release');
  await send('Target.closeTarget',{targetId:second.targetId});
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await send('Page.navigate',{url:origin+'/?filter_type=huovilainen&filter_contour=0&filter_mod_on=false&osc_mod_on=false&loudness_attack=0&loudness_sustain=10&osc1_enabled=true&osc2_enabled=false&osc3_enabled=false&effects_enabled=false'});
  await new Promise(r=>setTimeout(r,500));await waitPage();
  const result=await evaluate(async()=>{
   const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async f=>{const end=performance.now()+20000;while(!f()){if(performance.now()>end)throw Error('audio ready timeout');await wait(10);}};
   document.querySelector('[data-testid="power-button"]').click();await until(()=>upgradeProbe.ready);
   const p=upgradeProbe;const key=document.querySelector('[data-testid="key-C4"]');key.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1}));
   const level=()=>{const a=new Float32Array(p.meter.fftSize);p.meter.getFloatTimeDomainData(a);if(!a.every(Number.isFinite))throw Error('nonfinite offline audio');return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);};
   p.node.port.postMessage({filterControls:{cutoff:5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait(500);const high=level();
   p.node.port.postMessage({filterControls:{cutoff:-5,contour:0,keyboardControl1:false,keyboardControl2:false}});await wait(500);const low=level();
   if(!(high>1e-5&&low<high*.5))throw Error(JSON.stringify({high,low}));
   const url=p.urls.find(u=>u.includes('/huovilainen-worklet-processor.js?v='));if(!url||!p.names.includes('huovilainen-worklet-processor-optimized'))throw Error('wrong processor');
   const bytes=await(await fetch(url)).text();if(!bytes.includes('exports.setSampleRate(sampleRate)')||!bytes.includes('huovilainen-worklet-processor-optimized'))throw Error('stale basic bytes');
   const cachesNow=await caches.keys();return {actualRate:p.context.sampleRate,high,low,url,registration:p.names,ready:p.ready,caches:cachesNow,offline:true};
  });rows.push({origin,legacy:port===5199,...failedInstall,oldWindowReloaded:true,...result});
  await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 }
}finally{await fs.writeFile(process.argv[2]??'/tmp/filter-upgrade-native.json',JSON.stringify(rows,null,2));await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});await send('Page.navigate',{url:'about:blank'});ws.close();}
console.log(JSON.stringify(rows,null,2));
