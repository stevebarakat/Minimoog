// Real worker acknowledgements/updates plus a narrowly injected setup rejection.
// Paired with filter-upgrade-server.py and an isolated prior-release fixture.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9271';
const origin=process.env.OFFLINE_APP_URL??'http://localhost:5292';
const failureOrigin=process.env.OFFLINE_FAILURE_URL??'http://localhost:5293';
const target=await(await fetch(endpoint+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 let serial=0,failure;const pending=new Map(),rows=[],errors=[];
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}};
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(expression){const end=Date.now()+25000;while(Date.now()<end){try{if(await evaluate(`Boolean(${expression})`))return;}catch{/* reload can replace the execution context */}await wait(20);}throw Error('Timed out: '+expression);}
async function click(selector){const point=await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:b.contains(document.elementFromPoint(x,y))};})()`);assert.ok(point.hit,'trusted click target '+selector);for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1});}
const cards='[data-notification-id]',bell='[data-notification-launcher]';
const snapshot=()=>evaluate(`({acknowledgements:offlineProbe.ready,registrationCalls:offlineProbe.registrations,loads:Number(sessionStorage.getItem('offline-test-loads')),observedIds:offlineProbe.ids,cards:[...document.querySelectorAll('${cards}')].map(e=>e.dataset.notificationId),bell:document.querySelector('${bell}')?.getAttribute('aria-label')??null,entry:[...document.scripts].map(s=>s.src).find(s=>s.includes('/js/index-'))})`);
try{
 await send('Page.enable');await send('Runtime.enable');await send('Log.enable');await send('Network.enable');await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:789,deviceScaleFactor:1,mobile:false});
 for(const site of [origin,failureOrigin])await send('Storage.clearDataForOrigin',{origin:site,storageTypes:'all'});
 await fetch(origin+'/__reset',{method:'POST'});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
 localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));
 sessionStorage.setItem('offline-test-loads',String(Number(sessionStorage.getItem('offline-test-loads'))+1));
 window.offlineProbe={ready:0,registrations:0,ids:[]};
 Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map(),onstatechange:null})}});
 const nativeRegister=navigator.serviceWorker.register.bind(navigator.serviceWorker);
 navigator.serviceWorker.register=(...args)=>{offlineProbe.registrations++;return location.origin===${JSON.stringify(failureOrigin)}?Promise.reject(new Error('Test setup rejection')):nativeRegister(...args);};
 navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='OFFLINE_READY')offlineProbe.ready++;});
 new MutationObserver(()=>{for(const e of document.querySelectorAll('[data-notification-id]'))if(!offlineProbe.ids.includes(e.dataset.notificationId))offlineProbe.ids.push(e.dataset.notificationId);}).observe(document,{subtree:true,childList:true});
 `});
 await send('Page.navigate',{url:origin});
 await until(`offlineProbe?.ready>0&&navigator.serviceWorker.controller&&document.querySelector('[data-testid="power-button"]')`);
 await evaluate('new Promise(requestAnimationFrame)');
 const initial=await snapshot();assert.equal(initial.bell,null);assert.deepEqual(initial.observedIds,[]);assert.equal(initial.registrationCalls,1);assert.equal(initial.loads,1);
 rows.push({scenario:'confirmed initial offline readiness is silent',...initial});
 await evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration();window.oldController=navigator.serviceWorker.controller;await fetch('/__switch',{method:'POST'});await r.update();})()`);
 await until(`!!document.querySelector('[data-notification-open="app-update"]')`);
 assert.equal((await snapshot()).bell,'Notifications (1)');
 await click('[aria-label="Dismiss Update available"]');
 await evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration();window.waitingUpdate=r.waiting;navigator.serviceWorker.controller.postMessage({type:'GET_OFFLINE_STATUS'});})()`);
 await until('offlineProbe.ready>1');
 const dismissed=await snapshot();assert.deepEqual(dismissed.cards,[]);assert.equal(dismissed.bell,'Notifications (1)');assert.ok(!dismissed.observedIds.includes('offline-ready'));
 assert.ok(await evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration();return r.waiting===waitingUpdate&&navigator.serviceWorker.controller===oldController;})()`));
 await click(bell);await click('[data-notification-open="app-update"]');assert.ok(await evaluate(`!!document.querySelector('[data-notification-action="app-update"]')`));
 rows.push({scenario:'dismissed update remains actionable; repeated success acknowledgement adds no count or activation',...dismissed});
 await click('[data-notification-action="app-update"]');
 await until(`Number(sessionStorage.getItem('offline-test-loads'))===2&&offlineProbe.ready>0&&document.querySelector('[data-testid="power-button"]')`);
 await evaluate('new Promise(requestAnimationFrame)');
 const updated=await snapshot();assert.equal(updated.bell,null);assert.deepEqual(updated.observedIds,[]);assert.equal(updated.registrationCalls,1);
 rows.push({scenario:'explicitly approved update reload completes silently',...updated});
 await send('Page.navigate',{url:failureOrigin});
 await until(`location.origin===${JSON.stringify(failureOrigin)}&&!!document.querySelector('[data-notification-id="offline-setup"]')`);
 assert.equal((await snapshot()).bell,'Notifications (1)');
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:20,y:700});
 await until(`!document.querySelector('${cards}')`);
 assert.equal((await snapshot()).bell,'Notifications (1)');
 await click(bell);await click('[data-notification-open="offline-setup"]');assert.ok(await evaluate(`document.querySelector('[data-notification-detail="offline-setup"]').textContent.includes('Keep a network connection')`));
 const failed=await snapshot();assert.equal(failed.registrationCalls,1);assert.deepEqual(failed.observedIds,['offline-setup']);
 rows.push({scenario:'meaningful setup failure remains retained after card expiry without retrying registration',...failed});
}catch(error){failure=String(error);}finally{
 let diagnostics;try{diagnostics=await snapshot();}catch{/* document unavailable */}
 await fs.writeFile(process.argv[2]??'/tmp/offline-notifications-native.json',JSON.stringify({rows,failure,errors,diagnostics},null,2)+'\n');
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));await Promise.race([send('Page.close'),closed]);ws.close();
}
if(failure)throw Error(failure);console.log(rows.length,'offline notification browser cases');
