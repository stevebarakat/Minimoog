// Production-page first-note check. Native VCA output is calibrated with DC;
// oscillators/noise are disabled and every destination connection is muted.
import fs from 'node:fs';
const targets = await (await fetch(process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224/json')).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } });
const send = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const watchdog = setTimeout(() => { console.error('Startup validation timed out'); ws.close(); process.exit(1); }, 90000);
await send('Page.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
const results = [];
try {
  for (const rate of [44100, 48000, 96000]) {
    await send('Page.navigate', { url: 'about:blank' });
    await send('Storage.clearDataForOrigin', { origin: new URL(process.env.VOICE_APP_URL ?? 'http://localhost:4173/').origin, storageTypes: 'all' });
    const init = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      localStorage.clear();
      window.startupAudit = { contexts: [], errors: [] };
      window.addEventListener('error', e => startupAudit.errors.push(e.message));
      const Native = AudioContext, connect = AudioNode.prototype.connect;
      window.AudioContext = class extends Native { constructor(options) {
        super({ ...options, sampleRate: ${rate} });
        const mute = this.createGain(); mute.gain.value = 0; connect.call(mute, this.destination);
        startupAudit.contexts.push({ ctx: this, mute, events: [], oscillators: [], starts: 0, stops: 0 });
      }};
      const gain = Native.prototype.createGain, oscillator = Native.prototype.createOscillator;
      Native.prototype.createGain = function () {
        const node = gain.call(this), rec = startupAudit.contexts.find(r => r.ctx === this);
        if (rec) for (const method of ['setValueAtTime', 'linearRampToValueAtTime']) {
          const original = node.gain[method].bind(node.gain);
          node.gain[method] = (value, time) => { rec.events.push({ node, method, value, time, now: this.currentTime }); return original(value, time); };
        }
        return node;
      };
      Native.prototype.createOscillator = function () {
        const node = oscillator.call(this), rec = startupAudit.contexts.find(r => r.ctx === this);
        if (rec) { rec.oscillators.push(node); const start = node.start.bind(node), stop = node.stop.bind(node); node.start = (...args) => { rec.starts++; return start(...args); }; node.stop = (...args) => { rec.stops++; return stop(...args); }; }
        return node;
      };
      AudioNode.prototype.connect = function (target, ...args) {
        const rec = startupAudit.contexts.find(r => r.ctx === this.context);
        return connect.call(this, rec && target === this.context.destination ? rec.mute : target, ...args);
      };
    ` });
    const params = new URLSearchParams({ loudness_attack: '5', loudness_decay: '5', loudness_sustain: '8', filter_mod_on: 'false', osc_mod_on: 'false', effects_enabled: 'false', mix_noise_enabled: 'false', mix_noise_vol: '0', mix_noise_type: 'white' });
    for (const n of [1, 2, 3]) for (const [k, v] of Object.entries({ waveform: 'triangle', freq: '0', range: '8', enabled: 'false', volume: '5' })) params.set(`osc${n}_${k}`, v);
    await send('Page.navigate', { url: `${process.env.VOICE_APP_URL ?? 'http://localhost:4173/'}?${params}` });
    const run = async (verifyPowerTail) => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const until = async (predicate, label = 'Startup ready') => { const timeout = performance.now() + 10000; while (!predicate()) { if (performance.now() > timeout) throw Error('Timed out: ' + label); await wait(5); } };
      const assert = (v, m) => { if (!v) throw Error(m); };
      await until(() => document.querySelector('[data-testid="power-button"]'));
      document.querySelector('[data-testid="power-button"]').click();
      await until(() => startupAudit.contexts[0]?.starts === 3);
      const rec = startupAudit.contexts[0], ctx = rec.ctx;
      await wait(100); // Let the actual startup zero render before the first note.
      const baseline = rec.events.length;
      document.querySelector('[data-testid="key-C4"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
      await until(() => rec.events.slice(baseline).some(e => e.method === 'linearRampToValueAtTime' && e.value === 1));
      const ramp = rec.events.slice(baseline).find(e => e.method === 'linearRampToValueAtTime' && e.value === 1);
      const writes = rec.events.slice(baseline).filter(e => e.node === ramp.node);
      const start = writes.find(e => e.method === 'setValueAtTime');
      const meter = ctx.createAnalyser(); meter.fftSize = 512;
      ramp.node.connect(meter); meter.connect(rec.mute);
      const dc = ctx.createConstantSource(); dc.offset.value = 1; dc.connect(ramp.node); dc.start();
      const read = () => { const a = new Float32Array(512); meter.getFloatTimeDomainData(a); return Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length); };
      const audioWait = async seconds => { const t = ctx.currentTime + seconds; await until(() => ctx.currentTime >= t); };
      await audioWait(.05); const early = read(), elapsed = ctx.currentTime - start.time;
      await audioWait(.2); const later = read();
      const attack = ramp.time - start.time;
      assert(start.value === 0, 'First application attack overwrote zero: ' + start.value);
      assert(ramp.time === start.time + .05 * Math.exp(.5 * Math.log(300)), 'Actual URL attack deadline');
      assert(early > 0 && early < elapsed / attack, 'Rendered first attack must rise gradually');
      assert(later > early && later < 1, 'Attack continues rising');
      assert(rec.starts === 3 && rec.stops === 0 && rec.oscillators.length === 3, 'Three persistent application voices');
      assert(startupAudit.errors.length === 0, 'No page errors');
      document.querySelector('[data-testid="key-C4"]').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
      const power = {};
      if (verifyPowerTail) {
        const flush = () => audioWait((meter.fftSize + 128) / ctx.sampleRate + ctx.baseLatency);
        await audioWait(.05); power.releasedTailRms = read();
        assert(power.releasedTailRms > 0, 'Release tail exists before power off');
        await ctx.suspend(); const osTime = ctx.currentTime; await wait(25);
        assert(ctx.currentTime === osTime, 'Browser suspension freezes time');
        await ctx.resume(); await flush(); power.browserResumedRms = read();
        assert(power.browserResumedRms > 0, 'Browser suspension preserves release');
        const button = document.querySelector('[data-testid="power-button"]');
        const renderedPower = () => button.parentElement.querySelector('[aria-pressed]').getAttribute('aria-pressed') === 'true';
        const setPower = async on => {
          // Native state can change before React commits the next button handler.
          await until(() => renderedPower() === !on, 'power control ready before ' + on);
          button.click();
          await until(() => ctx.state === (on ? 'running' : 'suspended') && renderedPower() === on, 'power control committed ' + on);
        };
        await setPower(false);
        const offTime = ctx.currentTime; await wait(1000);
        assert(ctx.currentTime === offTime, 'Instrument power freezes audio time');
        await setPower(true); await flush();
        power.releasedAfterPowerRms = read();
        assert(power.releasedAfterPowerRms === 0, 'Released tail must not resume on power-on');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true }));
        await audioWait(.2); power.heldBeforePowerRms = read();
        assert(power.heldBeforePowerRms > 0, 'Held QWERTY note sounds');
        await setPower(false);
        await setPower(true); await flush();
        power.heldAfterPowerRms = read();
        assert(power.heldAfterPowerRms > 0, 'Held ownership survives application power cycling');
        await setPower(false);
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', code: 'KeyA', bubbles: true }));
        await setPower(true); await flush();
        power.releasedWhileOffRms = read();
        assert(power.releasedWhileOffRms === 0, 'Keyup while off stays silent');
        assert(startupAudit.contexts.length === 1 && rec.starts === 3 && rec.stops === 0 && rec.oscillators.length === 3, 'Same context and persistent voices across power cycles');
        assert(startupAudit.errors.length === 0, 'No power-cycle page errors');
      }
      dc.stop(); dc.disconnect(); meter.disconnect();
      return { power, rate: ctx.sampleRate, startGain: start.value, attackSeconds: attack, earlyRms: early, earlyElapsedSeconds: elapsed, earlyUpperGain: elapsed / attack, laterRms: later, starts: rec.starts, stops: rec.stops, pageErrors: startupAudit.errors };
    };
    const response = await send('Runtime.evaluate', { expression: `(${run.toString()})(${process.argv.includes('--verify-power-tail')})`, awaitPromise: true, returnByValue: true });
    results.push({ requestedRate: rate, ...response });
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: init.identifier });
    if (response.exceptionDetails) process.exitCode = 1;
  }
  fs.writeFileSync(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? '/tmp/first-note-startup.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  await send('Page.navigate', { url: 'about:blank' });
} finally { clearTimeout(watchdog); ws.close(); }
