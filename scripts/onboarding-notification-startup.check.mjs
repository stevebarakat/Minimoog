// First-frame production regression. Run against a newly launched browser profile.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9273';
const app=process.env.VOICE_APP_URL??'http://127.0.0.1:5284';
const historical=process.env.EXPECT_NOTIFICATION_FLASH==='1',disabled=process.env.ONBOARDING_DISABLED==='1';
const output=process.argv[2]??'/tmp/onboarding-notification-startup.json';
const browser=await(await fetch(endpoint+'/json/version')).json();
const target=await(await fetch(endpoint+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let sequence=0,failure,screenshotCount=0;const requests=new Map(),screenshots=[];
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;requests.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=requests.get(m.id);requests.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}
 if(m.method==='Page.screencastFrame'){
  void send('Page.screencastFrameAck',{sessionId:m.params.sessionId});
  if(screenshotCount++<12){const path=output.replace(/\.json$/,'')+'-frame-'+screenshotCount+'.jpg';screenshots.push({path,timestamp:m.params.metadata.timestamp});void fs.writeFile(path,Buffer.from(m.params.data,'base64'));}
 }};
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(expression){const deadline=Date.now()+25000;while(Date.now()<deadline){try{if(await evaluate(expression))return;}catch{/* document navigation */}await wait(20);}throw Error('Timed out: '+expression);}
let report;
try{
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setBypassServiceWorker',{bypass:true});await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 const {windowId}=await send('Browser.getWindowForTarget',{targetId:target.id});
 await send('Browser.setWindowBounds',{windowId,bounds:{width:1440,height:900}});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:789,deviceScaleFactor:1,mobile:false});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
 window.startupProbe={frames:[],transitions:[],audioContexts:0,initialOptions:localStorage.getItem('minimoog:options'),dismissedAt:null};
 ${disabled?`localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));`:''}
 const p=startupProbe;let previous='';
 const visible=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;};
 const snapshot=()=>({at:performance.now(),ui:!!document.querySelector('[data-testid="toolbar"]'),dialog:!!document.querySelector('[role="dialog"]'),cards:[...document.querySelectorAll('[data-notification-id]')].filter(visible).map(e=>e.dataset.notificationId),bell:visible(document.querySelector('[data-notification-launcher]'))});
 const changed=()=>{const row=snapshot(),key=JSON.stringify([row.ui,row.dialog,row.cards,row.bell]);if(key!==previous){previous=key;p.transitions.push(row);}};
 new MutationObserver(changed).observe(document,{subtree:true,childList:true,attributes:true});
 const frame=()=>{p.frames.push(snapshot());requestAnimationFrame(frame);};requestAnimationFrame(frame);
 window.addEventListener('onboarding-completed',()=>{p.dismissedAt=performance.now();});
 Object.defineProperty(navigator,'midi',{value:{requestAccess:()=>Promise.reject(new Error('Queued startup MIDI error'))}});
 const AC=AudioContext,connect=AudioNode.prototype.connect;window.AudioContext=class extends AC{constructor(o){super(o);p.audioContexts++;this.silentOutput=super.createGain();this.silentOutput.gain.value=0;connect.call(this.silentOutput,this.destination);}};
 AudioNode.prototype.connect=function(to,...args){return connect.call(this,to===this.context.destination&&this.context.silentOutput?this.context.silentOutput:to,...args);};
 `});
 await send('Page.startScreencast',{format:'jpeg',quality:65,maxWidth:1440,maxHeight:789,everyNthFrame:1});
 await send('Page.navigate',{url:app+'/?v=999'});
 await send('Page.bringToFront');
 if(disabled){
  await until(`startupProbe?.frames.some(f=>f.cards.includes('shared-link'))`);
  assert.equal(await evaluate(`startupProbe.frames.some(f=>f.dialog)`),false,'disabled tour never opens');
 }else{
  await until(`startupProbe?.frames.some(f=>f.dialog)`);
  assert.equal(await evaluate('startupProbe.initialOptions'),null,'enabled case requires fresh-profile preferences');
  await until(`startupProbe.frames.filter(f=>f.dialog).length>=3`);
  const flash=await evaluate(`startupProbe.frames.some(f=>f.cards.length&&!f.dialog&&startupProbe.dismissedAt===null)`);
  assert.equal(flash,historical,'first rendered frames must reject notification flash before onboarding');
  if(!historical){
   await until(`startupProbe.frames.at(-1).at-startupProbe.frames.find(f=>f.dialog).at>=6500`);
   assert.equal(await evaluate(`startupProbe.frames.some(f=>f.cards.length||f.bell)`),false,'no card or bell in any frame during onboarding');
   assert.equal(await evaluate('startupProbe.audioContexts'),0,'tour does not initialize audio');
  }
  const hit=await evaluate(`(()=>{const b=document.querySelector('[aria-label="Skip onboarding"]'),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:b.contains(document.elementFromPoint(x,y))};})()`);assert.ok(hit.hit);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:hit.x,y:hit.y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:hit.x,y:hit.y,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:20,y:700});
  await until(`startupProbe.dismissedAt!==null&&startupProbe.frames.some(f=>f.at>=startupProbe.dismissedAt&&f.cards.includes('shared-link'))`);
  if(!historical){
   await until(`startupProbe.transitions.some(f=>f.at>startupProbe.dismissedAt+4900&&!f.cards.includes('shared-link'))`);
   const duration=await evaluate(`(()=>{const shown=startupProbe.transitions.find(f=>f.at>=startupProbe.dismissedAt&&f.cards.includes('shared-link'));const hidden=startupProbe.transitions.find(f=>f.at>shown.at&&!f.cards.includes('shared-link'));return hidden.at-shown.at;})()`);
   assert.ok(duration>=4990&&duration<7000,'full five-second budget begins after dismissal: '+duration);
   assert.ok(await evaluate(`!!document.querySelector('[data-notification-launcher]')`),'expired recovery remains behind the bell');
  }
 }
}catch(error){failure=String(error);}finally{
 try{report=await evaluate(`({...startupProbe,diagnostics:{hasFocus:document.hasFocus(),visibility:document.visibilityState,active:document.activeElement?.outerHTML.slice(0,400),hovered:[...document.querySelectorAll('[data-notification-id]:hover')].map(e=>e.dataset.notificationId),cards:[...document.querySelectorAll('[data-notification-id]')].map(e=>({id:e.dataset.notificationId,rect:e.getBoundingClientRect().toJSON()}))},entry:[...document.scripts].map(s=>s.src).find(s=>s.includes('/js/index-'))})`);}catch{report={};}
 await send('Page.stopScreencast');await fs.writeFile(output,JSON.stringify({browser:browser.Browser,historical,disabled,screenshots,...report,failure},null,2)+'\n');
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));
 await Promise.race([send('Page.close'),closed]);ws.close();
}
if(failure)throw Error(failure);console.log('First-frame startup verification passed:',{historical,disabled,frames:report.frames.length});
