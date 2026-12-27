// Long native renders of production registry factories and the production range table.
import fs from 'node:fs';
const targets=await(await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
await send('Page.enable');await send('Page.navigate',{url:process.env.VOICE_APP_URL ?? 'http://localhost:5173/'});
const probe=async()=>{
 const factories=await Promise.all([1,2,3].map(async n=>(await import('/src/components/OscillatorBank/audio/oscillator'+n+'.ts'))['createOscillator'+n]));
 const assert=(v,m)=>{if(!v)throw Error(m);};const rows=[];
 for(const rate of [44100,48000,96000])for(const [index,factory] of factories.entries())for(const test of [
  {mode:'glide-rejoin',range:1/128,input:440,expected:6.875},
  {mode:'tracked-floor',range:1/128,input:8.175798915643707,expected:.15625},
  {mode:'fixed-visible-minimum',range:1/128,input:55,expected:.4296875},
  {mode:'fixed-center',range:1/128,input:440,expected:3.4375},
  {mode:'normal-8-foot-floor',range:1,input:8.175798915643707,expected:20},
 ]){
  const ctx=new OfflineAudioContext(1,rate*40,rate);
  const voice=factory({audioContext:ctx,waveform:'triangle',frequency:0,range:test.range===1/128?'lo':'8',gain:1},ctx.destination);
  voice.start(test.input);
  if(test.mode.startsWith('fixed'))voice.setPitchControls(1,test.input);
  let transitions=[];
  if(test.mode==='glide-rejoin'){
    voice.setPitchControls(1,55);
    const first=ctx.suspend(.5).then(async()=>{transitions.push(ctx.currentTime);voice.setFrequency(880,2);await ctx.resume();});
    const second=ctx.suspend(1).then(async()=>{transitions.push(ctx.currentTime);voice.setPitchControls(1,null);await ctx.resume();});
    const rendering=ctx.startRendering();await Promise.all([first,second]);
    var rendered=await rendering;
  } else rendered=await ctx.startRendering();
  const buffer=rendered;const a=buffer.getChannelData(0),zeros=[];
  for(let i=rate*(test.mode==='glide-rejoin'?5:1);i<a.length;i++)if(a[i-1]<=0&&a[i]>0)zeros.push(i-1-a[i-1]/(a[i]-a[i-1]));
  assert(zeros.length>4,'Enough sub-audio cycles');const span=zeros.at(-1)-zeros[0],hz=(zeros.length-1)*rate/span,bound=1200*Math.log2(1+2/(span-2)),cents=1200*Math.log2(hz/test.expected);
  assert(ctx.sampleRate===rate,'Actual rate');assert(Math.abs(cents)<=bound,JSON.stringify({test,rate,hz,cents,bound}));
  voice.cleanup();
  rows.push({transitions,factory:index+1,...test,requestedRate:rate,actualRate:ctx.sampleRate,cycles:zeros.length-1,hz,cents,boundCents:bound,seconds:buffer.duration});
 }
 return {userAgent:navigator.userAgent,scope:'Actual production registry factories with production LO table. Offline source/gain rendering; production-app routing is verified separately.',rows};
};
const result=await send('Runtime.evaluate',{expression:`(${probe.toString()})()`,awaitPromise:true,returnByValue:true});
fs.writeFileSync(process.argv[2] ?? '/tmp/lo-native-owner.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));await send('Page.navigate',{url:'about:blank'});ws.close();if(result.exceptionDetails)process.exitCode=1;
