// Production preset provenance/status checks using trusted CDP input; no audible output.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9271';
const app=process.env.VOICE_APP_URL??'http://127.0.0.1:5310';
const frozen=JSON.parse(await fs.readFile('src/utils/__tests__/fixtures/settings-baseline.json','utf8'));
const ids=new Set(frozen.factory.map(p=>p.id));
const source=await fs.readFile('src/data/presets.ts','utf8');
const factories=[...source.matchAll(/id:\s*"([^"]+)",\s*name:\s*"([^"]+)"[\s\S]*?category:\s*"([^"]+)"/g)].map(m=>({id:m[1],name:m[2],category:m[3]})).filter(p=>ids.has(p.id));
assert.equal(factories.length,35);
const target=await(await fetch(endpoint+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let serial=0,failure,phase='startup';const pending=new Map(),rows=[];
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}};
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(expression){const end=Date.now()+20000;while(Date.now()<end){try{if(await evaluate(`Boolean(${expression})`))return;}catch{/* navigation context */}await wait(20);}throw Error('Timed out: '+expression);}
const trigger='[data-onboarding="presets"] button[aria-label^="Select a preset"]';
async function pointer(selector){const p=await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b)throw Error('missing target');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:b.contains(document.elementFromPoint(x,y))};})()`);assert.ok(p.hit,'physical hit target '+selector);for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});}
async function key(key,code,virtual){for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});}
async function ready(){await until(`document.readyState==='complete'&&document.querySelector('${trigger}')`);await evaluate('document.fonts.ready.then(()=>true)');}
async function power(rate){if(!await evaluate(`presetProbe.context?.state==='running'`))await pointer('[role="button"][aria-label="Power Switch"]');await until('presetProbe.ready&&presetProbe.context.state==="running"');assert.equal(await evaluate('presetProbe.context.sampleRate'),rate);assert.equal(await evaluate('presetProbe.voices.length'),3);}
const measure=()=>evaluate(`(()=>{const b=document.querySelector('${trigger}');return {text:b.textContent.trim(),width:b.getBoundingClientRect().width,label:b.getAttribute('aria-label')};})()`);
async function status(name,state,width){await until(`document.querySelector('${trigger}').getAttribute('aria-label')===${JSON.stringify('Select a preset: ')}+${JSON.stringify(name+', '+state)}`);const m=await measure();assert.equal(m.text,'Presets');assert.equal(m.width,width);return m;}
async function choose(p){await pointer(trigger);await until(`document.querySelector('[role="listbox"]')`);await evaluate(`{const b=[...document.querySelectorAll('[role="listbox"] button')].find(b=>b.querySelector('.dropdown-label')?.textContent===${JSON.stringify(p.name)});if(!b)throw Error('missing preset');b.dataset.presetTarget='true';}`);await pointer('[data-preset-target]');await until(`!document.querySelector('[role="listbox"]')`);}
async function badge(p,expected){await pointer(trigger);await until(`document.querySelector('[role="listbox"]')`);const r=await evaluate(`(()=>{const box=document.querySelector('[role="listbox"]'),first=box.querySelector('[role="option"]'),selected=box.querySelector('[aria-selected="true"]'),b=selected?.querySelector('.active-label,.inactive-label');return {first:first?.querySelector('.dropdown-label')?.textContent,selected:selected?.querySelector('.dropdown-label')?.textContent,badge:b?.textContent,color:b?getComputedStyle(b).backgroundColor:null,count:box.querySelectorAll('[role="option"]').length};})()`);assert.equal(r.first,p.name);assert.equal(r.selected,p.name);assert.equal(r.badge,expected);return r;}
async function category(value){
 await send('Page.bringToFront');
 await evaluate(`document.querySelector('${trigger}').focus();document.querySelector('[aria-label="Filter by category"]').focus()`);
 // Existing category names have distinct initial letters. Native select typeahead
 // avoids OS popup-arrow differences; the browser dispatches the real change.
 const letter=value[0].toLowerCase();
 for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:letter,code:'Key'+letter.toUpperCase(),windowsVirtualKeyCode:letter.toUpperCase().charCodeAt(0),...(type==='keyDown'?{text:letter,unmodifiedText:letter}:{})});
 await until(`document.querySelector('[aria-label="Filter by category"]').value===${JSON.stringify(value)}`);
}
async function focusKnob(){await evaluate(`(async()=>{const n=document.querySelector('#main-volume'),end=performance.now()+10000;while(performance.now()<end){n.focus();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);if(document.activeElement===n)return true;}throw Error('knob focus');})()`);}
try{
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 for(const rate of [44100,48000,96000]){
  const injection=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
   window.presetProbe={voices:[],ready:false};const AC=AudioContext,connect=AudioNode.prototype.connect;
   window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});presetProbe.context=this;this.silentOutput=this.createGain();this.silentOutput.gain.value=0;connect.call(this.silentOutput,this.destination);}createOscillator(){const n=super.createOscillator();presetProbe.voices.push(n);return n;}};
   AudioNode.prototype.connect=function(to,...args){return connect.call(this,to===this.context.destination?this.context.silentOutput:to,...args);};
   const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')presetProbe.ready=true;});this.port.start();}}};
   if(sessionStorage.getItem('preset-test-rate')!=='${rate}'){localStorage.clear();localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));sessionStorage.setItem('preset-test-rate','${rate}');}
   Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map(),onstatechange:null})}});
  `});
  try{
   phase='factory selections '+rate;await send('Page.navigate',{url:app});await ready();await power(rate);const width=(await measure()).width;
   for(const p of factories){await choose(p);await status(p.name,'Active',width);assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),p.id);const b=await badge(p,'Active');assert.equal(b.count,35);assert.equal(b.color,'rgb(41, 163, 41)');await pointer(trigger);}
   const p=factories.find(p=>p.id==='classic-minimoog-lead')??factories[0];await choose(p);await choose(p);await status(p.name,'Active',width);
   phase='edit reload revert '+rate;const original=await evaluate(`Number(document.querySelector('#main-volume').getAttribute('aria-valuenow'))`);await focusKnob();const down=original>0;await key(down?'ArrowLeft':'ArrowRight',down?'ArrowLeft':'ArrowRight',down?37:39);await status(p.name,'Modified',width);assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),p.id);
   const modified=await badge(p,'Modified');assert.equal(modified.color,'rgb(255, 200, 87)');await pointer(trigger);
   if(rate===48000){const shot=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile('/tmp/preset-origin-compact.png',Buffer.from(shot.data,'base64'));await badge(p,'Modified');const open=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile('/tmp/preset-origin-modified.png',Buffer.from(open.data,'base64'));await pointer(trigger);}
   await send('Page.reload');await ready();await status(p.name,'Modified',width);await power(rate);await focusKnob();await key(down?'ArrowRight':'ArrowLeft',down?'ArrowRight':'ArrowLeft',down?39:37);await status(p.name,'Active',width);
   await pointer('[role="button"][aria-label="Tuner"]');await status(p.name,'Active',width);await pointer('[role="button"][aria-label="Tuner"]');await status(p.name,'Active',width);await pointer('[role="button"][aria-label="Main Output"]');await status(p.name,'Active',width);await pointer('[role="button"][aria-label="Main Output"]');await status(p.name,'Active',width);
   await pointer('[role="button"][aria-label="Aux Output"]');await status(p.name,'Modified',width);await pointer('[role="button"][aria-label="Aux Output"]');await status(p.name,'Active',width);
   phase='category '+rate;await badge(p,'Active');await category(p.category);let first=await evaluate(`document.querySelector('[role="listbox"] [role="option"] .dropdown-label')?.textContent`);assert.equal(first,p.name);const other=factories.find(q=>q.category!==p.category).category;await category(other);assert.equal(await evaluate(`document.querySelectorAll('[role="listbox"] [aria-selected="true"]').length`),0);assert.equal(await evaluate(`document.querySelectorAll('[role="listbox"] [role="option"]').length`),factories.filter(q=>q.category===other).length);await category('All');await pointer(trigger);
   for(const viewportWidth of [1024,800,1440]){await send('Emulation.setDeviceMetricsOverride',{width:viewportWidth,height:1000,deviceScaleFactor:1,mobile:false});await until(`document.querySelector('${trigger}')`);assert.equal((await measure()).width,width);assert.equal((await measure()).text,'Presets');}
   phase='repair and URL boundaries '+rate;await evaluate(`{const s=JSON.parse(localStorage.getItem('minimoog:synth-settings'));s.unknown='repair';localStorage.setItem('minimoog:synth-settings',JSON.stringify(s));}`);await send('Page.reload');await ready();assert.equal((await measure()).label,'Select a preset: Custom patch');assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),null);
   await evaluate(`localStorage.setItem('lastLoadedPresetId','unknown-factory')`);await send('Page.reload');await ready();assert.equal((await measure()).label,'Select a preset: Custom patch');assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),null);
   await power(rate);await choose(p);await send('Page.navigate',{url:app+'/?v=1&main_volume=0'});await ready();await until(`document.querySelector('${trigger}').getAttribute('aria-label')==='Select a preset: Custom patch'`);assert.equal(await evaluate(`localStorage.getItem('lastLoadedPresetId')`),null);assert.equal((await measure()).width,width);assert.equal(await evaluate(`JSON.parse(localStorage.getItem('minimoog:synth-settings')).mainVolume`),0);
   rows.push({rate,actualRate:rate,factories:35,triggerWidth:width,triggerText:'Presets',activeModifiedReverted:true,modifiedReload:true,utilityExclusions:true,visibleAuxIsSound:true,categoryFilter:true,desktopTabletWidths:[1440,1024,800],unknownIdRejected:true,repairAndURLClearOrigin:true});
  }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});}
 }
}catch(error){failure={phase,message:String(error)};}finally{
 await fs.writeFile(process.argv[2]??'/tmp/preset-origin-native.json',JSON.stringify({rows,failure},null,2)+'\n');const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));await Promise.race([send('Page.close'),closed]);ws.close();
}
if(failure)throw Error(JSON.stringify(failure));console.log(rows.length,'preset-origin native rates verified');
