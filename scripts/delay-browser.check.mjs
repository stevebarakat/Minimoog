import fs from 'node:fs/promises';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9264',app=process.env.VOICE_APP_URL??'http://localhost:5201';
const target=(await(await fetch(endpoint+'/json')).json()).find(t=>t.type==='page'),w=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>w.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();w.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){pending.get(m.id)(m.result);pending.delete(m.id);}};const send=(method,params={})=>new Promise(r=>{const k=++id;pending.set(k,r);w.send(JSON.stringify({id:k,method,params}));});
await send('Page.navigate',{url:app});await new Promise(r=>setTimeout(r,500));
const probe=async()=>{
 const worker=await(await fetch('/sw.js')).text(),build=JSON.parse(worker.match(/const BUILD = (\{.*\});/)[1]),url=build.precache.find(e=>e.url.includes('/delay-processor.js?v=')).url,rows=[];
 const assert=(x,m)=>{if(!x)throw Error(m);};
 for(const rate of [44100,48000,96000])for(const seconds of [.001,.100013,1,1.9,2])for(const feedback of [0,.3,.95]){
  const tap=Math.floor(Math.fround(seconds)*rate),ctx=new OfflineAudioContext(1,tap*4+128,rate);assert(ctx.sampleRate===rate,'actual rate');await ctx.audioWorklet.addModule(url);
  const node=new AudioWorkletNode(ctx,'delay-processor',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],parameterData:{delayTime:seconds,feedback,wetLevel:1,dryLevel:0,enabled:1}}),buffer=ctx.createBuffer(1,tap*4+128,rate);buffer.getChannelData(0)[0]=1;const source=ctx.createBufferSource();source.buffer=buffer;source.connect(node);node.connect(ctx.destination);source.start();const out=(await ctx.startRendering()).getChannelData(0);let first=null,maxError=0;
  for(let n=0;n<=tap*4;n++){assert(Number.isFinite(out[n]),'finite output');const expected=n>=tap&&n%tap===0?feedback**(n/tap-1):0;maxError=Math.max(maxError,Math.abs(out[n]-expected));if(first===null&&Math.abs(out[n])>.5)first=n;}
  assert(maxError<2e-7,JSON.stringify({rate,seconds,feedback,maxError}));assert(first===tap,'first echo exact');rows.push({rate,actualRate:ctx.sampleRate,seconds,deliveredSeconds:Math.fround(seconds),feedback,firstEchoFrame:first,quantizedSeconds:first/rate,maxError,module:url});
 }
 for(const rate of [44100,48000,96000]){
  const ctx=new OfflineAudioContext(1,rate*4,rate);await ctx.audioWorklet.addModule(url);const node=new AudioWorkletNode(ctx,'delay-processor',{parameterData:{delayTime:.1,feedback:0,wetLevel:1,dryLevel:0,enabled:1}});const buffer=ctx.createBuffer(1,rate*4,rate),impulse=Math.floor(rate*1.25);buffer.getChannelData(0)[impulse]=1;const source=ctx.createBufferSource();source.buffer=buffer;source.connect(node);node.connect(ctx.destination);source.start();let edit;
  const changed=ctx.suspend(.5).then(async()=>{edit=ctx.currentTime;node.parameters.get('delayTime').setValueAtTime(2,edit);await ctx.resume();});const rendering=ctx.startRendering();await changed;const out=(await rendering).getChannelData(0),first=out.findIndex(v=>Math.abs(v)>.5);assert(out.every(Number.isFinite),'finite live edit');assert(first===impulse+rate*2,'live tap change preserves time');rows.push({rate,actualRate:ctx.sampleRate,liveEditTime:edit,firstEchoFrame:first,expected:impulse+rate*2});
 }
 return rows;
};
const result=await send('Runtime.evaluate',{expression:`(${probe.toString()})()`,awaitPromise:true,returnByValue:true});await fs.writeFile(process.argv[2]??'/tmp/delay-browser.json',JSON.stringify(result,null,2));await send('Page.navigate',{url:'about:blank'});w.close();if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);console.log(result.result.value.length,'native delay cases passed');
