import fs from 'node:fs/promises';
const endpoint=process.env.VOICE_BROWSER_URL??'http://127.0.0.1:9262';
const target=(await(await fetch(endpoint+'/json')).json()).find(t=>t.type==='page'),ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.navigate',{url:process.env.VOICE_APP_URL??'http://localhost:5197/'});await new Promise(r=>setTimeout(r,700));
const probe=async()=>{
 const page=await(await fetch('/')).text(),js=page.match(/src="([^"]*\/js\/index-[^"]+)"/)[1],bundle=await(await fetch(js)).text();
 const version=bundle.match(/"\/audio\/moog-filters\/huovilainen\/huovilainen-worklet-processor\.js":\{version:"([^"]+)"/);
 // Read the generated worker's complete-release manifest; no source-module imports.
 const worker=await(await fetch('/sw.js')).text(),manifest=JSON.parse(worker.match(/const BUILD = (\{.*\});/)[1]);
 const module=manifest.precache.find(e=>e.url.includes('huovilainen-worklet-processor.js?v=')),wasm=manifest.precache.find(e=>e.url.includes('.wasm?v='));if(!module||!wasm)throw Error('manifest interface');void version;
 const rows=[];
 for(const rate of [44100,48000,96000]){
  const ctx=new OfflineAudioContext(1,rate*2,rate);await ctx.audioWorklet.addModule(module.url);
  const node=new AudioWorkletNode(ctx,'huovilainen-worklet-processor-optimized',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
  const wasmBytes=await(await fetch(wasm.url,{integrity:wasm.integrity})).arrayBuffer();
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('readiness')),10000);node.port.onmessage=e=>{if(e.data?.type==='filter-ready'){clearTimeout(timer);resolve();}if(e.data?.type==='filter-error')reject(Error(e.data.error));};node.port.postMessage(wasmBytes);});
  node.port.postMessage({cutOff:1000});node.port.postMessage({resonance:0});
  const input=ctx.createBuffer(1,rate*2,rate),data=input.getChannelData(0);for(let n=0;n<data.length;n++)data[n]=.001*Math.sin(2*Math.PI*1000*n/rate);
  const source=ctx.createBufferSource();source.buffer=input;source.connect(node);node.connect(ctx.destination);source.start();const output=(await ctx.startRendering()).getChannelData(0);let re=0,im=0;for(let n=rate;n<output.length;n++){if(!Number.isFinite(output[n]))throw Error('nonfinite');re+=output[n]*Math.cos(2*Math.PI*1000*n/rate);im+=output[n]*Math.sin(2*Math.PI*1000*n/rate);}
  const gainDb=20*Math.log10(2*Math.hypot(re,im)/rate/.001);if(Math.abs(gainDb+12.39077)>.5)throw Error(JSON.stringify({rate,gainDb}));rows.push({requestedRate:rate,actualRate:ctx.sampleRate,gainDb,module:module.url,ready:true,scope:'Native offline production module/WASM; production routing verified separately'});
 }
 return rows;
};
const r=await send('Runtime.evaluate',{expression:`(${probe.toString()})()`,awaitPromise:true,returnByValue:true});await fs.writeFile(process.argv[2]??'/tmp/filter-rate-native.json',JSON.stringify(r,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);console.log(JSON.stringify(r.result.value,null,2));
