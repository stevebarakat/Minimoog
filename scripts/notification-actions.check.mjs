// Explicit microphone/clipboard action regressions against the production app.
// Browser permissions are injected; clicks, worklets, timers and announcements are real.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9282';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5314';
const historical = process.env.EXPECT_HISTORICAL_REJECTION === '1';
const target = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let serial = 0, failure, phase = 'startup';
const pending = new Map(), rows = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++serial; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
});
ws.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const promise = pending.get(message.id); pending.delete(message.id);
    message.error ? promise.reject(message.error) : promise.resolve(message.result);
  }
};
const evaluate = async expression => {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description);
  return response.result.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(expression) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { if (await evaluate(`Boolean(${expression})`)) return; } catch { /* navigation */ }
    await wait(20);
  }
  throw Error('Timed out: ' + expression);
}
async function pointer(selector) {
  const point = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b) throw Error('Missing target'); const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2; return {x,y,hit:b.contains(document.elementFromPoint(x,y))}; })()`);
  assert.ok(point.hit, 'physical hit target ' + selector);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', clickCount: 1 });
  // A pointer resting on a floating card must not accidentally pause its timer.
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 15, y: 750 });
}
const titles = { microphone: 'Microphone access denied', clipboard: 'Preset Error' };
const card = type => `[data-notification-id][aria-label="${titles[type]}"]`;
async function attempt(type) {
  const before = await evaluate(`probe.calls.${type}`);
  await pointer(type === 'microphone' ? '[role="button"][aria-label="External Input"]' : '[aria-label="Copy current settings as URL to share or save"]');
  await until(`probe.calls.${type} === ${before + 1}`);
  if (type === 'microphone' && !await evaluate('probe.allow.microphone')) await until(`document.querySelector('[role="button"][aria-label="External Input"]').getAttribute('aria-pressed') === 'false'`);
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBypassServiceWorker', { bypass: true });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 789, deviceScaleFactor: 1, mobile: false });
  for (const rate of [44100, 48000, 96000]) {
    const injection = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      localStorage.clear(); localStorage.setItem('minimoog:options', JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));
      window.probe={calls:{microphone:0,clipboard:0},allow:{microphone:false,clipboard:false},announcements:[],ready:false};
      const AC=AudioContext, connect=AudioNode.prototype.connect;
      window.AudioContext=class extends AC { constructor(o){super({...o,sampleRate:${rate}});probe.context=this;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);} };
      AudioNode.prototype.connect=function(to,...rest){return connect.call(this,to===this.context.destination?this.context.mute:to,...rest);};
      const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW {constructor(...args){super(...args);if(String(args[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')probe.ready=true;});this.port.start();}}};
      Object.defineProperty(navigator,'midi',{value:{requestAccess:async()=>({inputs:new Map(),onstatechange:null})}});
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{probe.calls.clipboard++;if(!probe.allow.clipboard)throw new DOMException('Denied','NotAllowedError');probe.copied=text;}}});
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{probe.calls.microphone++;if(!probe.allow.microphone)throw new DOMException('Denied','NotAllowedError');probe.capture=probe.context.createMediaStreamDestination();return probe.capture.stream;}}});
      new MutationObserver(()=>{for(const n of document.querySelectorAll('[role="status"],[aria-live]'))if(n.textContent.trim())probe.announcements.push(n.textContent.trim());}).observe(document,{subtree:true,childList:true,characterData:true});
    ` });
    try {
      phase = 'power ' + rate;
      await send('Page.navigate', { url: app + '/?v=999' });
      await until(`document.readyState === 'complete' && document.querySelector('[data-notification-id="shared-link"]')`);
      await pointer('[aria-label="Dismiss Shared settings link"]');
      await pointer('[role="button"][aria-label="Power Switch"]');
      await until('probe.ready && probe.context.state === "running"');
      assert.equal(await evaluate('probe.context.sampleRate'), rate);
      for (const type of ['microphone', 'clipboard']) {
        phase = type + ' ' + rate;
        await attempt(type); await until(`document.querySelector(${JSON.stringify(card(type))})`);
        await until(`probe.announcements.some(text=>text.includes(${JSON.stringify(titles[type])}))`);
        await until(`!document.querySelector(${JSON.stringify(card(type))})`);
        const announcementIndex = await evaluate('probe.announcements.length');
        await attempt(type);
        const repeatedVisible = await evaluate(`!!document.querySelector(${JSON.stringify(card(type))})`);
        assert.equal(repeatedVisible, !historical, type + ' repeated failure must present a fresh card');
        if (historical) {
          rows.push({ rate, type, actualRate: rate, repeatedFailureSuppressed: true, independentlyReproduced: true });
          console.log('Reproduced historical suppression:', rate, type);
          // Reopen the retained error so microphone success can be compared too.
          await pointer('[data-notification-launcher]');
          await pointer(`[aria-label="Dismiss ${titles[type]}"]`);
          continue;
        }
        await until(`probe.announcements.slice(${announcementIndex}).some(text=>text.includes(${JSON.stringify(titles[type])}))`);
        await evaluate('new Promise(resolve=>setTimeout(resolve,3500))');
        await attempt(type); // Still visible: this must renew, not keep the old deadline.
        const renewed = await evaluate('performance.now()');
        await evaluate('new Promise(resolve=>setTimeout(resolve,2500))');
        assert.ok(await evaluate(`!!document.querySelector(${JSON.stringify(card(type))})`), 'renewed card survives the previous expiry deadline');
        await until(`!document.querySelector(${JSON.stringify(card(type))})`);
        const renewedVisibleMs = await evaluate('performance.now()') - renewed;
        assert.ok(renewedVisibleMs >= 4900, 'renewed full visible budget: ' + renewedVisibleMs);
        await attempt(type); assert.ok(await evaluate(`!!document.querySelector(${JSON.stringify(card(type))})`));
        await evaluate(`probe.allow.${type}=true`); await attempt(type);
        await until(`!document.querySelector(${JSON.stringify(card(type))})`);
        assert.equal(await evaluate(`document.querySelector('[data-notification-launcher]').getAttribute('aria-label')`), 'Notifications (1)', 'only unrelated shared recovery remains');
        if (type === 'microphone') {
          await until(`document.querySelector('[role="button"][aria-label="External Input"]').getAttribute('aria-pressed') === 'true'`);
          await pointer('[role="button"][aria-label="External Input"]');
        } else assert.match(await evaluate('probe.copied'), /[?&]v=1/);
        rows.push({ rate, type, actualRate: rate, repeatVisible: true, renewedVisibleMs, reannounced: true, successCleared: true, unrelatedRecoveryRetained: true });
        console.log('Verified:', rate, type);
      }
    } finally { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier }); }
  }
} catch (error) { failure = { phase, message: String(error) }; }
finally {
  await fs.writeFile(process.argv[2] ?? '/tmp/notification-actions-native.json', JSON.stringify({ historical, rows, failure }, null, 2) + '\n');
  const closed = new Promise(resolve => ws.addEventListener('close', resolve, { once: true }));
  await Promise.race([send('Page.close'), closed]); ws.close();
}
if (failure) throw Error(JSON.stringify(failure));
