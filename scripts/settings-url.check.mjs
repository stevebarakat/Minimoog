import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9271';
const app = process.env.VOICE_APP_URL ?? 'http://127.0.0.1:5214';
const frozen = JSON.parse(await fs.readFile('src/utils/__tests__/fixtures/settings-baseline.json', 'utf8'));
const browser = await (await fetch(endpoint + '/json/version')).json();
const buildEntry = (await (await fetch(app)).text()).match(/src="([^"]*\/js\/index-[^"]+)"/)?.[1];
assert.ok(buildEntry, 'production entry');
const target = (await (await fetch(endpoint + '/json')).json()).find(t => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const loads = new Set();
const loaded = () => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => { loads.delete(done); reject(Error("page load timeout")); }, 20000);
  const done = () => { clearTimeout(timeout); loads.delete(done); resolve(); };
  loads.add(done);
});
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Page.loadEventFired') for (const done of [...loads]) done(); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 30000 }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
const navigate = async (url) => { const load = loaded(); await send('Page.navigate', { url }); await load; };
const reload = async () => { const load = loaded(); await send('Page.reload'); await load; };
const probe = async ({ rate, kind, durable = false }) => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const until = async f => { const end = performance.now() + 15000; while (!f()) { assert(performance.now() < end, 'startup timeout: ' + document.body.innerText.slice(0, 300)); await wait(10); } };
  await until(() => document.querySelector('[data-testid="power-button"]') && document.querySelector('[aria-label="Shared settings link"]'));
  const raw = localStorage.getItem('minimoog:synth-settings'), saved = JSON.parse(raw);
  assert(saved.mixer.external.enabled === false, 'external input remains off');
  if (kind === 'delay') assert(saved.delay.time === 4 && saved.delay.feedback === 0, 'grouped delay fallback');
  if (kind === 'mixer') assert(saved.mixer.noise.volume === 0 && saved.mixer.external.volume === 0, 'mixer zero fallbacks');
  if (kind === 'enum') assert(saved.oscillator3.waveform === 'triangle' && saved.oscillator3.range === '8' && saved.oscillator3.frequency === -9, 'enum fallback and valid sibling');
  if (kind === 'partial') assert(saved.oscillator3.frequency === 9 && saved.oscillator3.volume === 2.25 && saved.oscillator3.range === '4' && saved.mainVolume === 0 && saved.modWheel === 0 && saved.effectsEnabled === false && saved.delay.feedback === 0, 'v1 partial siblings and zero/false');
  if (kind === 'unknown') assert(urlCheck.writes === 0 && document.body.innerText.includes('No settings from this link were applied.'), 'unknown version did not apply');
  const query = location.search;
  if (durable) { await wait(11000); assert(location.search === query, 'link retained beyond ten seconds'); }
  document.querySelector('[data-testid="power-button"]').click();
  await until(() => urlCheck.context?.state === 'running' && urlCheck.ready);
  assert(urlCheck.context.sampleRate === rate, 'actual sample rate');
  assert(urlCheck.voices.length === 3 && urlCheck.voices.every(o => Number.isFinite(o.frequency.value) && Number.isFinite(o.detune.value)), 'persistent finite oscillators');
  assert(urlCheck.gains.every(g => Number.isFinite(g.gain.value)), 'finite gains');
  assert(urlCheck.microphoneRequests === 0, 'no microphone consent request');
  return { kind, requestedRate: rate, actualRate: urlCheck.context.sampleRate, writes: urlCheck.writes, durable, query, saved, ready: true, finiteParams: true, microphoneRequests: urlCheck.microphoneRequests };
};
function instrumentation(rate) {
  return `window.urlCheck={voices:[],gains:[],writes:0,microphoneRequests:0};
const Native=AudioContext,connect=AudioNode.prototype.connect;
window.AudioContext=class extends Native{constructor(o){super({...o,sampleRate:${rate}});urlCheck.context=this;this.mute=this.createGain();this.mute.gain.value=0;connect.call(this.mute,this.destination);}createGain(){const n=super.createGain();urlCheck.gains.push(n);return n;}createOscillator(){const n=super.createOscillator();urlCheck.voices.push(n);return n;}};
AudioNode.prototype.connect=function(t,...r){return connect.call(this,t===this.context.destination?this.context.mute:t,...r);};
const AW=AudioWorkletNode;window.AudioWorkletNode=class extends AW{constructor(...a){super(...a);if(String(a[1]).includes('huovilainen')){this.port.addEventListener('message',e=>{if(e.data?.type==='filter-ready')urlCheck.ready=true;});this.port.start();}}};
const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='minimoog:synth-settings')urlCheck.writes++;return set.call(this,k,v);};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{urlCheck.copied=text;}}});
if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{urlCheck.microphoneRequests++;throw Error('Unexpected microphone request');};`;
}
await send('Page.enable'); await send('Network.enable');
await send('Network.setBypassServiceWorker', { bypass: true }); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
const rows = [];
try {
  for (const rate of [44100, 48000, 96000]) {
    const base = structuredClone(frozen.canonical);
    base.mainVolume = 3.25; base.oscillator3.volume = 2.25; base.oscillator3.range = '4';
    const instrument = await send('Page.addScriptToEvaluateOnNewDocument', { source: instrumentation(rate) });
    try {
      for (const [kind, query] of [
        ['delay', '?delay_enabled=true&delay_time=50&delay_feedback=0'],
        ['mixer', '?mix_noise_enabled=true&mix_noise_type=white&mix_noise_vol=abc&mix_ext_vol=abc'],
        ['enum', '?osc3_waveform=unknown&osc3_range=unknown&osc3_freq=-9&osc3_volume=0'],
        ['partial', '?v=1&osc3_freq=%2B9&mod_wheel=0&main_volume=0&effects_enabled=false&delay_feedback=0'],
        ['factory', '?' + frozen.factory[0].url],
        ['unknown', '?v=99&delay_enabled=true&delay_time=50&main_volume=10#saved'],
      ]) {
        const seed = await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.clear();localStorage.setItem('minimoog:synth-settings',${JSON.stringify(JSON.stringify(base))});urlCheck.writes=0;` });
        await navigate(app + query);
        const row = await evaluate(`(${probe.toString()})(${JSON.stringify({ rate, kind, durable: kind === 'partial' })})`);
        await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: seed.identifier });
        rows.push(row);
        if (kind === 'unknown') {
          assert.deepEqual(row.saved, base);
          const recoveryLoad = loaded();
          await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Open without this link').click()`);
          await recoveryLoad;
          row.recovery = await evaluate(`({query:location.search,hash:location.hash,saved:JSON.parse(localStorage.getItem('minimoog:synth-settings')),writes:urlCheck.writes})`);
          assert.deepEqual(row.recovery.saved, base); assert.equal(row.recovery.query, ''); assert.equal(row.recovery.hash, '#saved'); assert.equal(row.recovery.writes, 0);
        } else {
          await reload();
          const reloaded = await evaluate(`(${probe.toString()})(${JSON.stringify({ rate, kind })})`);
          assert.deepEqual(reloaded.saved, row.saved); assert.equal(reloaded.query, row.query);
          row.reload = { sameSettings: true, queryRetained: true, ready: reloaded.ready, actualRate: reloaded.actualRate };
          await evaluate(`document.querySelector('[aria-label="Copy current settings as URL to share or save"]').click()`);
          const copied = await evaluate(`new Promise((resolve,reject)=>{const end=Date.now()+5000;const poll=()=>{if(urlCheck.copied)return resolve(urlCheck.copied);if(Date.now()>end)return reject(Error('share timeout'));setTimeout(poll,10);};poll();})`);
          assert.equal(new URL(copied).searchParams.get('v'), '1');
          await navigate(copied);
          const shared = await evaluate(`(${probe.toString()})(${JSON.stringify({ rate, kind: 'shared' })})`);
          assert.deepEqual(shared.saved, row.saved);
          row.share = { version: 1, sameSettings: true, ready: shared.ready, actualRate: shared.actualRate };
        }
      }
    } finally { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: instrument.identifier }); }
  }
} finally {
  await fs.writeFile(process.argv[2] ?? '/tmp/settings-b-native.json', JSON.stringify({ browser: browser.Browser, app, buildEntry, rows, scope: 'Production startup, reload, durable links, UI share and recovery; muted sink, not listening or hardware verification.' }, null, 2) + '\n');
  await send('Page.navigate', { url: 'about:blank' }); ws.close();
}
console.log(rows.length, 'native URL cases with reload/share/recovery');
