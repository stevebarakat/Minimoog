// Native PR #39 re-review: trusted CDP input, real history and controller-change reload.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9271';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5214';
const historical = process.argv.includes('--historical');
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
  if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 20000 }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(expression) {
  const end = Date.now() + 20000;
  while (Date.now() < end) { try { if (await evaluate(expression)) return; } catch { /* navigation can destroy an old execution context */ } await wait(25); }
  throw Error('Native readiness timeout: ' + expression);
}
const ready = async () => {
 if(historical) return until(`document.readyState==='complete' && !!document.querySelector('[aria-label="Shared settings link"]')`);
 await until(`document.readyState==='complete' && !!document.querySelector('[aria-label^="Notifications ("]')`);
 if(!await evaluate(`!!document.querySelector('[aria-label="Shared settings link"]')`)) await pointer('[aria-label^="Notifications ("]');
 await until(`!!document.querySelector('[aria-label="Shared settings link"]')`);
};
async function navigate(url) {
  // Invalidate the old DOM before asking the browser to commit another document.
  await evaluate('document.documentElement.dataset.leaving="true"');
  await send('Page.navigate', { url });
  await until(`!document.documentElement.dataset.leaving && document.readyState==='complete'`);
}
async function reload() {
  await evaluate('document.documentElement.dataset.leaving="true"');
  await send('Page.reload');
  await until(`!document.documentElement.dataset.leaving && document.readyState==='complete'`);
}
const recovery = historical ? `[aria-label="Shared settings link"] button` : `[data-notification-action="shared-link"]`;
async function key(key, code, virtual, modifiers = 0) {
  await send('Page.bringToFront');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtual, modifiers, ...(key === 'Enter' || key === ' ' ? {text:key==='Enter'?'\r':' ',unmodifiedText:key==='Enter'?'\r':' '} : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual, modifiers });
}
async function hit(selector, scroll = true) {
  return evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b)throw Error('missing target');${scroll ? "b.scrollIntoView({block:'center'});" : ''}const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y),s=getComputedStyle(b);return {x,y,width:r.width,height:r.height,hit:b===h||b.contains(h),hitTag:h?.tagName,font:s.fontSize,outline:s.outlineStyle,outlineWidth:s.outlineWidth,visible:x>=0&&y>=0&&x<innerWidth&&y<innerHeight};})()`);
}
async function openRecovery() {
  if (!historical && !await evaluate(`!!document.querySelector('[data-notification-detail="shared-link"]')`)) await pointer('[data-notification-open="shared-link"]');
}
async function pointer(selector, scroll = true) {
  if (!historical && selector === recovery) await openRecovery();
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
const saved = () => evaluate(`JSON.parse(localStorage.getItem('minimoog:synth-settings'))`);
async function edit(rate) {
  await power(rate);
  await send('Page.bringToFront');
  // The clicked rocker queues a focus callback. Observe stable focus across frames rather
  // than assuming that programmatic focus has survived that callback or adding a sleep.
  await evaluate(`(async()=>{const n=document.querySelector('#main-volume'),end=performance.now()+15000;while(performance.now()<end){n.focus();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);if(document.activeElement===n&&!n.classList.contains('disabled'))return true;}throw Error('stable knob focus timeout');})()`);
  await key('ArrowRight', 'ArrowRight', 39);
  await until(`Number(document.querySelector('#main-volume').getAttribute('aria-valuenow'))>0`);
  const s = await saved(); assert.ok(s.mainVolume > 0); return s.mainVolume;
}
function instrument(rate) {
  return `window.urlReview={voices:[],gains:[],ready:false};const AC=AudioContext,connect=AudioNode.prototype.connect;
window.AudioContext=class extends AC{constructor(o){super({...o,sampleRate:${rate}});urlReview.context=this;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlReview.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlReview.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.mute:t,...r);};const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlReview.ready=true;});this.port.start();}}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlReview.copied=text;}}});`;
}
const canonical = JSON.parse(await fs.readFile('src/utils/__tests__/fixtures/settings-baseline.json', 'utf8')).canonical;
const link = '/?v=1&main_volume=0&effects_enabled=false#original';
async function fresh(url) { await navigate('about:blank'); await navigate(url); await ready(); }
let serveOld = true;
const worker = await fs.readFile('dist/sw.js', 'utf8');
const oldWorker = worker.replace(/("version":")[^"]+/, '$1review-baseline');
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  try {
    if (name.includes('..')) throw Error('invalid path');
    const data = name === 'sw.js' ? (serveOld ? oldWorker : worker) : await fs.readFile(path.join('dist', name));
    const ext = path.extname(name), mime = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext];
    res.writeHead(200, { 'Content-Type': mime ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(5226, '127.0.0.1', r));
await send('Page.enable'); await send('Page.bringToFront'); await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Runtime.enable'); await send('Runtime.addBinding', { name: 'reportInteraction' }); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Network.setBypassServiceWorker', { bypass: true });
try {
  for (const rate of historical ? [48000] : [44100, 48000, 96000]) {
    const injected = await send('Page.addScriptToEvaluateOnNewDocument', { source: instrument(rate) });
    try {
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 789, deviceScaleFactor: 1, mobile: false });
      await navigate(app);
      await evaluate(`localStorage.clear();localStorage.setItem('minimoog:synth-settings',${JSON.stringify(JSON.stringify(canonical))});localStorage.setItem('unrelated-review','keep');localStorage.setItem('minimoog:options',JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));localStorage.setItem('minimoog:effects-open','[]');localStorage.setItem('minimoog:effects-positions',JSON.stringify({delay:{x:-12.25,y:29.5}}));`);
      await fresh(app + link);
      // Simulate an existing navigation consumer without dropping the installed marker.
      await evaluate(`history.replaceState({...history.state,router:{key:'keep'}},'')`);
      const originalState = await evaluate('history.state');
      phase = JSON.stringify({rate,stage:'edit/reload'});
      const edited = await edit(rate);
      await reload(); await ready();
      const afterReload = (await saved()).mainVolume;
      rows.push({ kind: 'edit-reload', rate, edited, afterReload, preserved: afterReload === edited });
      if (!historical) {
        assert.equal(afterReload, edited);
        const reloadedEntry = await evaluate('history.state');
        assert.deepEqual(reloadedEntry.router, originalState.router);
        assert.equal(reloadedEntry.__minimoogSharedLink.url, originalState.__minimoogSharedLink.url);
        assert.equal(typeof reloadedEntry.__minimoogSharedLink.documentId, 'string');
        assert.notEqual(reloadedEntry.__minimoogSharedLink.documentId, originalState.__minimoogSharedLink.documentId);
        await power(rate);
        await pointer('[aria-label="Copy current settings as URL to share or save"]');
        await until('!!urlReview.copied');
        const copied = await evaluate('urlReview.copied');
        assert.equal(Number(new URL(copied).searchParams.get('main_volume')), edited);
        assert.equal(new URL(copied).searchParams.get('v'), '1');
        rows.push({ kind: 'copy-current', rate, copiedVolume: edited });
        await pointer(recovery);
        await until(`!location.search && document.readyState==='complete' && !!document.querySelector('[data-testid="power-button"]')`);
        assert.equal((await saved()).mainVolume, edited);
        assert.equal(await evaluate(`localStorage.getItem('unrelated-review')`), 'keep');
        const nav = await send('Page.getNavigationHistory');
        await send('Page.navigateToHistoryEntry', { entryId: nav.entries[nav.currentIndex - 1].id });
        await ready(); assert.equal((await saved()).mainVolume, edited);
        rows.push({ kind: 'recovery-back', rate, edited, preserved: true, unrelatedStorage: 'keep' });
        await fresh(app + link); assert.equal((await saved()).mainVolume, 0);
        rows.push({ kind: 'fresh-navigation', rate, originalApplied: true });
        phase = JSON.stringify({rate,stage:'new-tab preparation'});
        await edit(rate);
        // A genuine separate browsing context starts with no application marker.
        const newTab = await send('Target.createTarget', { url: app + link });
        const attached = await send('Target.attachToTarget', { targetId: newTab.targetId, flatten: true });
        // Read via the new target's independent CDP connection to avoid borrowing the current DOM.
        const tabInfo = (await (await fetch(endpoint + '/json')).json()).find(t => t.id === newTab.targetId);
        const other = new WebSocket(tabInfo.webSocketDebuggerUrl); await new Promise(r => other.addEventListener('open', r, { once: true }));
        let newId = 0; const calls = new Map(); other.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { calls.get(m.id)(m.result); calls.delete(m.id); } };
        const otherEval = expression => new Promise(resolve => { const id = ++newId; calls.set(id, resolve); other.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
        const end = Date.now() + 20000; let result;
        do { result = await otherEval(`document.querySelector('[aria-label="Shared settings link"]') && JSON.parse(localStorage.getItem('minimoog:synth-settings')).mainVolume`); if (result.result?.value === 0) break; await wait(25); } while (Date.now() < end);
        assert.equal(result.result?.value, 0); other.close(); await send('Target.detachFromTarget', { sessionId: attached.sessionId }); await send('Target.closeTarget', { targetId: newTab.targetId });
        rows.push({ kind: 'new-tab', rate, originalApplied: true });
      } else assert.notEqual(afterReload, edited, 'historical reload defect reproduced');

      for (const [width, height] of [[1440,789],[1366,768],[1280,720],[1024,768],[800,600],[1920,1080],[390,844]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 761 });
        for (const query of historical ? ['?v=99'] : ['?v=1&main_volume=0', '?v=99']) {
          await fresh(app + '/' + query);
          await openRecovery();
          const rect = await hit(recovery);
          const layout = await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(recovery)}),n=b.closest('[data-notification-detail]')??b.closest('[data-notification-id]')??b.closest('aside'),v=document.querySelector('[data-notification-viewport]'),r=n.getBoundingClientRect();return {font:getComputedStyle(n).fontSize,notice:{top:r.top,bottom:r.bottom},live:!!n.querySelector('[role="status"]'),buttonOutsideLive:!b.closest('[role="status"]'),floating:!!v&&getComputedStyle(v).position==='fixed'};})()`);
          assert.ok(rect.hit && rect.visible && rect.height >= 44 && parseFloat(rect.font) >= (historical?16:14));
          assert.ok(layout.live && layout.buttonOutsideLive && (historical||layout.floating));
          for (const action of ['pointer', 'Enter', 'Space']) {
            phase = JSON.stringify({rate,width,height,query,action});
            console.log('Input', phase);
            if (action !== 'pointer') { await fresh(app + '/' + query); }
            await openRecovery();
            await evaluate(`{const b=document.querySelector(${JSON.stringify(recovery)});for(const type of ['pointerdown','click','keydown']) b.addEventListener(type,e=>reportInteraction(JSON.stringify({type:e.type,trusted:e.isTrusted,key:e.key})));}`);
            let focus;
            const storageBefore = await evaluate(`Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]))`);
            const start = events.length;
            if (action === 'pointer') await pointer(recovery, false);
            else {
              // Start in the document, then use only forward Tab. Shift-Tab from the first
              // focusable element can move focus into browser chrome and strand the next key.
              await send('Page.bringToFront');
              await evaluate(`{document.body.tabIndex=-1;document.body.focus();document.body.removeAttribute('tabindex');}`);
              let reached = false;
              for(let count=0;count<200;count++) {
                await key('Tab', 'Tab', 9);
                reached = await evaluate(`document.activeElement===document.querySelector(${JSON.stringify(recovery)})`);
                if(reached)break;
              }
              assert.ok(reached, 'forward Tab reaches recovery');
              focus = await hit(recovery, false);
              assert.ok(await evaluate(`document.activeElement===document.querySelector(${JSON.stringify(recovery)})`));
              assert.ok(focus.outline !== 'none' && parseFloat(focus.outlineWidth) >= 3);
              await key(action === 'Enter' ? 'Enter' : ' ', action, action === 'Enter' ? 13 : 32);
            }
            await until(`!location.search && document.readyState==='complete'`);
            assert.equal(await evaluate(`localStorage.getItem('unrelated-review')`), 'keep');
            assert.deepEqual(await evaluate(`Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]))`),storageBefore);
            const input = events.slice(start); assert.ok(input.some(e => e.type === 'click' && e.trusted));
            if (action === 'pointer') assert.ok(input.some(e => e.type === 'pointerdown' && e.trusted));
            rows.push({ kind: 'recovery-layout', rate, width, height, version: query.includes('99') ? 'unsupported' : 1, action, rect, layout, focus, input, unrelatedStorage: 'all records preserved' });
          }
        }
      }
      if (!historical) {
        // A real waiting worker and controllerchange trigger the app's existing reload handler.
        await send('Emulation.setDeviceMetricsOverride', { width:1440,height:789,deviceScaleFactor:1,mobile:false });
        const origin = 'http://127.0.0.1:5226'; serveOld = true;
        await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
        await send('Network.setBypassServiceWorker', { bypass: false });
        await fresh(origin + link);
        await until(`!!navigator.serviceWorker.controller`);
        const edited = await edit(rate), before = await evaluate('history.state');
        serveOld = false;
        await evaluate(`navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)`);
        await until(`!!document.querySelector('[data-notification-open="app-update"]')||!![...document.querySelectorAll('button')].find(b=>b.textContent==='Update and reload')`);
        if(await evaluate(`!!document.querySelector('[data-notification-open="app-update"]')`))await pointer('[data-notification-open="app-update"]');
        const update = `[data-notification-action="app-update"], [aria-label="App updates"] button`;
        await pointer(update);
        await until(`!!navigator.serviceWorker.controller && !!document.querySelector('[aria-label="Shared settings link"]') && performance.getEntriesByType('navigation')[0].type==='reload'`);
        assert.equal((await saved()).mainVolume, edited);
        const updated = await evaluate('history.state');
        assert.equal(updated.__minimoogSharedLink.url, before.__minimoogSharedLink.url);
        assert.equal(typeof updated.__minimoogSharedLink.documentId, 'string');
        assert.notEqual(updated.__minimoogSharedLink.documentId, before.__minimoogSharedLink.documentId);
        await power(rate);
        rows.push({ kind: 'real-app-update-reload', rate, edited, preserved: true, markerPreserved: true, actualRate: await evaluate('urlReview.context.sampleRate') });
        await send('Network.setBypassServiceWorker', { bypass: true });
      }
      console.log('Verified', rate, 'Hz', historical ? 'historical reproduction' : 'review corrections');
    } finally { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected.identifier }); }
  }
} catch(error) {
  let page;
  try { page = await evaluate(`({url:location.href,focused:document.hasFocus(),active:document.activeElement?.outerHTML.slice(0,400),state:history.state})`); } catch { page = 'navigation context unavailable'; }
  failure = {message:String(error),phase,page,events:events.slice(-12)};
  throw error;
} finally {
  await fs.writeFile(process.argv.find(x => x.endsWith('.json')) ?? '/tmp/settings-url-review.json', JSON.stringify({ browser: version.Browser, app, historical, failure, buildEntry: (await (await fetch(app)).text()).match(/src="([^"]*\/js\/index-[^"]+)"/)?.[1], rows }, null, 2) + '\n');
  await send('Page.navigate', { url: 'about:blank' }); ws.close(); server.closeAllConnections(); server.close();
}
console.log(rows.length, 'native review observations');
