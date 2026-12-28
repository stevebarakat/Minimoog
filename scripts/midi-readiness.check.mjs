// Rendered audio and note ownership for MIDI held before the first audio graph.
// Real page (Vite or a production build), stubbed MIDI ports, muted output.
// Disconnects are simulated state-change events, not physical hardware.
// See docs/persistent-voice-audit.md.
import fs from 'node:fs';
const targets = await (await fetch(`${process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224'}/json`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } });
const send = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const watchdog = setTimeout(() => { console.error('MIDI readiness validation timed out'); process.exit(1); }, process.argv.includes('--lo') ? 600000 : 240000);
const app = process.env.VOICE_APP_URL ?? 'http://localhost:5173/';
const rates = process.argv.filter(arg => arg.startsWith('--rate=')).map(arg => Number(arg.split('=')[1]));
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

const instrument = rate => `
  localStorage.clear();
  // This suite exercises instrument input, not the modal onboarding tour.
  localStorage.setItem("minimoog:options", JSON.stringify({welcomeTour:false,tooltips:false,magnifyKnobs:false,onboardingVisible:false}));
  window.readiness = { contexts: [], errors: [], filterEvents: [], inputs: ['first', 'second'].map(id => ({ id, name: id, type: 'input', state: 'connected', onmidimessage: null })) };
  window.addEventListener('error', e => readiness.errors.push(e.message));
  window.addEventListener('unhandledrejection', e => readiness.errors.push(String(e.reason)));
  navigator.requestMIDIAccess = async () => (readiness.access = { inputs: new Map(readiness.inputs.map(input => [input.id, input])), onstatechange: null });
  const nativeFetch = window.fetch;
  window.fetch = async (...args) => { if (readiness.holdFilter && String(args[0]?.url ?? args[0]).includes('.wasm')) { readiness.filterHeld = true; await readiness.holdFilter; } return nativeFetch(...args); };
  if (new URLSearchParams(location.search).has('hold_filter')) readiness.holdFilter = new Promise(resolve => { readiness.releaseFilter = resolve; });
  if (new URLSearchParams(location.search).has('filter_timing')) {
    const Worklet = AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet { constructor(...args) {
      super(...args);
      this.port.addEventListener('message', event => { if (event.data?.type === 'filter-ready') readiness.filterAcknowledged = true; });
      this.port.start();
    } };
  }
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (message, ...args) { if (message?.envelopeAttack || message?.envelopeRelease) readiness.filterEvents.push(structuredClone(message)); return post.call(this, message, ...args); };
  const Native = AudioContext, connect = AudioNode.prototype.connect;
  window.AudioContext = class extends Native { constructor(options) {
    super({ ...options, sampleRate: ${rate} });
    const meter = this.createAnalyser(), mute = this.createGain(); meter.fftSize = 16384; mute.gain.value = 0;
    connect.call(meter, mute); connect.call(mute, this.destination);
    readiness.contexts.push({ context: this, meter, mute, voices: [], controls: [], stops: 0, connections: [] });
  } };
  for (const [method, list] of [['createOscillator', 'voices'], ['createConstantSource', 'controls']]) {
    const create = Native.prototype[method];
    Native.prototype[method] = function () { const node = create.call(this), record = readiness.contexts.find(r => r.context === this), stop = node.stop.bind(node);
      record?.[list].push(node); node.stop = (...args) => { record.stops++; return stop(...args); }; return node; };
  }
  AudioNode.prototype.connect = function (target, ...args) { const record = readiness.contexts.find(r => r.context === this.context); record?.connections.push([this, target]); return connect.call(this, record && target === this.context.destination ? record.meter : target, ...args); };
`;

const page = async scenario => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const assert = (value, message) => { if (!value) throw Error(`${scenario}: ${message}`); };
  const until = async (predicate, label) => { const end = performance.now() + 10000; while (!predicate()) { if (performance.now() > end) throw Error(`${scenario} timed out: ${label}`); await wait(5); } };
  const untilLong=async predicate=>{const deadline=performance.now()+60000;while(!predicate()){assert(performance.now()<deadline,'long sub-audio capture stalled');await wait(10);}};
  const hz = midi => 440 * 2 ** ((midi - 69) / 12), C4 = 60, G4 = 67, A4 = 69, C5 = 72, checks = [], publicationChecks = [];
  const midi = (on, note, input = 0, channel = 0) => readiness.inputs[input].onmidimessage({ data: new Uint8Array([(on ? 0x90 : 0x80) | channel, note, on ? 100 : 0]) });
  const panic = (cc, input = 0, channel = 0) => readiness.inputs[input].onmidimessage({ data: new Uint8Array([0xb0 | channel, cc, 0]) });
  const connect = (state, input = 0, fresh = false) => {
    if (fresh) readiness.inputs[input] = { ...readiness.inputs[input], onmidimessage: null };
    const port = readiness.inputs[input]; port.state = state;
    if (state === 'connected') readiness.access.inputs.set(port.id, port);
    else readiness.access.inputs.delete(port.id);
    readiness.access.onstatechange({ port });
  };
  const releases = () => readiness.filterEvents.filter(e => e.envelopeRelease).length;
  const qwerty = (on, key) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key, code: 'Key' + key.toUpperCase(), bubbles: true }));
  const pointer = (on, note) => document.querySelector(`[data-testid="key-${note}"]`).dispatchEvent(new PointerEvent(on ? 'pointerdown' : 'pointerup', { bubbles: true, pointerId: 1 }));
  const button = () => document.querySelector('[data-testid="power-button"]');
  const assertPublished = async (note, label) => {
    const active = () => [...document.querySelectorAll('[data-testid^="key-"][aria-pressed="true"]')].map(key => key.dataset.testid.slice(4));
    await until(() => JSON.stringify(active()) === JSON.stringify(note === null ? [] : [note]), label);
    publicationChecks.push({ label, active: active() });
  };
  await until(() => button() && readiness.inputs.every(input => input.onmidimessage), 'page and MIDI inputs');
  assert(!document.querySelector('[role="dialog"]'), 'onboarding is disabled before instrument keyboard input');
  assert(readiness.contexts.length === 0, 'no audio context may exist before power-on');
  const powerOn = async () => { button().click(); await until(() => readiness.contexts[0]?.voices.length === 3 && readiness.contexts[0].context.state === 'running', 'first graph'); return readiness.contexts[0]; };
  const attacks = () => readiness.filterEvents.filter(e => e.envelopeAttack).map(e => e.envelopeAttack.startCutoff);
  // Documented full-tracking cutoffs at filter cutoff -2, independent of the app's own calculation.
  const cutoff = { [C4]: 503.590591, [G4]: 1727.015950, [A4]: 1985.679964, [C5]: 2417.658222 };
  const assertAttacks = (notes, label) => {
    const values = attacks(); assert(values.length === notes.length, `${label}: ${values.length} filter attacks, expected ${notes.length}`);
    values.forEach((value, i) => assert(Math.abs(value - cutoff[notes[i]]) < 1e-5, `${label}: attack ${i} cutoff ${value}`));
  };
  const settle = async record => { const at = record.context.currentTime + .05 + record.meter.fftSize / record.context.sampleRate + record.context.baseLatency; await until(() => record.context.currentTime >= at, 'audio clock'); };
  const rms = record => { const a = new Float32Array(record.meter.fftSize); record.meter.getFloatTimeDomainData(a); return Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length); };
  const assertPitch = async (record, note, label, fine = 2) => {
    // The unchanged filter smooths cutoff by 0.1 per 128-sample block.
    // Exclude its transient before filling the pitch analyser; keep the pitch bound.
    const coefficientBlocks = Math.ceil(Math.log(1e-5) / Math.log(0.9));
    const settledAt = record.context.currentTime + coefficientBlocks * 128 / record.context.sampleRate;
    await until(() => record.context.currentTime >= settledAt, 'filter coefficient settling');
    if (scenario === 'panic') await settle(record);
    await settle(record);
    let a = new Float32Array(record.meter.fftSize); record.meter.getFloatTimeDomainData(a);
    if (scenario.startsWith('osc3:lo:')) {
      const capture=record.context.createScriptProcessor(4096,1,1), chunks=[];let frames=0;
      const gain=record.connections.find(([source,target])=>source===record.voices[2]&&target instanceof GainNode)[1];
      capture.onaudioprocess=e=>{chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));frames+=e.inputBuffer.length;};
      gain.connect(capture);capture.connect(record.mute);
      await untilLong(()=>frames>=40*record.context.sampleRate);
      gain.disconnect(capture);capture.disconnect();capture.onaudioprocess=null;
      // Exclude the first two probe buffers (connection/input priming) and
      // the final buffer; partial boundary zeros are not oscillator crossings.
      const complete=chunks.slice(2,-1);
      a=new Float32Array(complete.length*4096);let offset=0;for(const chunk of complete){a.set(chunk,offset);offset+=chunk.length;}
    }
    let zeros = []; for (let i = 1; i < a.length; i++) if (a[i - 1] <= 0 && a[i] > 0) zeros.push(i - 1 - a[i - 1] / (a[i] - a[i - 1]));
    assert(zeros.length > 4, `${label}: output is silent`);
    let discardedIntervals=0;
    if(scenario.startsWith('osc3:lo:')){
      // ScriptProcessor transport can omit render quanta under load. Select
      // the longest continuous run using median period, independently of target.
      const periods=zeros.slice(1).map((z,i)=>z-zeros[i]),sorted=[...periods].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)];
      let start=0,best=zeros.slice(0,1);
      for(let i=0;i<periods.length;i++){
        if(Math.abs(periods[i]-median)>2){if(i+1-start>best.length)best=zeros.slice(start,i+1);start=i+1;discardedIntervals++;}
      }
      if(zeros.length-start>best.length)best=zeros.slice(start);
      assert(discardedIntervals<=periods.length*.1,'Too many discontinuous capture periods');
      assert(best.length>=6,'Need five contiguous complete sub-audio periods');zeros=best;
    }
    const span = zeros.at(-1) - zeros[0], measured = (zeros.length - 1) * record.context.sampleRate / span, expected = hz(note) * 2 ** (fine / 1200);
    const cents = 1200 * Math.log2(measured / expected), bound = 1200 * Math.log2(1 + 2 / (span - 2));
    assert(Math.abs(cents) <= bound, `${label}: ${measured} Hz, expected ${expected}`);
    checks.push({ discardedIntervals, label, expected, measured, cents, bound });
  };
  const assertSilent = async (record, label) => { await wait(400); await settle(record); assert(rms(record) === 0, `${label}: rms ${rms(record)}`); checks.push({ label, rms: 0 }); };

  let record;
  if (scenario === 'power-policy') {
    midi(true,C4);record=await powerOn();await assertPitch(record,C4,'initial ownership survives readiness');
    button().click();await until(()=>record.context.state==='suspended','explicit off');
    const offEvents=readiness.filterEvents.length;
    midi(true,G4);midi(true,G4);midi(true,C5,1,2);
    assert(readiness.filterEvents.length===offEvents,'off-time note-ons emit no authoritative gate events');
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    await assertPublished('C4','off-time notes do not replace held owner');
    midi(false,C4);panic(120,1,2);connect('disconnected',1);
    await assertPublished(null,'off-time cleanup drains held owner');
    button().click();await until(()=>record.context.state==='running','on');await assertSilent(record,'off-time notes never replay');
    midi(true,G4);await assertPitch(record,G4,'new on-time note plays');
    button().click();await until(()=>record.context.state==='suspended','off with held note');
    midi(true,G4);midi(true,C5,0,1);panic(123);
    await assertPublished(null,'panic during off clears repeated held owner');
    button().click();await until(()=>record.context.state==='running','resume after panic');await assertSilent(record,'panic and ignored overlap leave silence');
    await record.context.suspend();midi(true,C5);await assertPublished('C5','browser suspension accepts ownership');
    await record.context.resume();await assertPitch(record,C5,'browser-suspended note sounds');midi(false,C5);await assertSilent(record,'browser-suspended note releases');
  } else if (scenario.startsWith('filter-timing')) {
    const modulation = scenario.endsWith('-on');
    const check = (label, note, action, release = false) => {
      const count = readiness.filterEvents.length;
      action();
      const fresh = readiness.filterEvents.slice(count);
      assert(fresh.length === 1, `${label}: exactly one synchronous event, got ${fresh.length}`);
      const payload = release ? fresh[0].envelopeRelease : fresh[0].envelopeAttack;
      assert(payload, `${label}: correct attack/release order`);
      assert(fresh[0].forModulation === (modulation ? true : undefined), `${label}: mode flag`);
      const observed = release ? payload.targetCutoff : payload.startCutoff;
      assert(Math.abs(observed - cutoff[note]) < 1e-5, `${label}: owned-note cutoff`);
      if (!release) assert(payload.attackTime === .05 && payload.decayTime === .05 && payload.sustainLevel === 1, `${label}: contour timing unchanged`);
      checks.push({ label, observed, synchronous: true, modulation, payload });
    };
    if (scenario.includes('pending')) {
      midi(true, G4); record = await powerOn();
      await until(() => readiness.filterHeld, 'held filter download');
      midi(true, C5); midi(false, C5);
      if (scenario.includes('released')) midi(false, G4);
      assert(readiness.filterEvents.length === 0, 'no messages before readiness');
      readiness.releaseFilter();
      await until(() => readiness.filterAcknowledged, 'native filter acknowledgement');
      if (scenario.includes('released')) {
        await wait(500);
        assert(readiness.filterEvents.length === 0, 'released readiness request never attacks');
        checks.push({ label: 'release before readiness', events: 0 });
      } else {
        await until(() => attacks().length === 1, 'held-note replay');
        assertAttacks([G4], 'latest held note after readiness');
        assert(readiness.filterEvents[0].forModulation === (modulation ? true : undefined), 'replay mode flag');
        checks.push({ label: 'readiness replays only the held G4', cutoff: attacks()[0] });
        check('replayed G4 release', G4, () => midi(false, G4), true);
      }
    } else {
      midi(true, C4); record = await powerOn(); await until(() => attacks().length === 1, 'warmup readiness');
      midi(false, C4); await assertSilent(record, 'warmup release');
      const before = record.connections.length;
      for (const glide of [false, true]) {
        if (glide) {
          const toggle = document.querySelector('[aria-label="Glide (On/Off)"]'); assert(toggle, 'glide switch'); toggle.click(); await wait(50);
        }
        check(`MIDI G4 first glide ${glide}`, G4, () => midi(true, G4));
        check('pointer C5 overlap', C5, () => pointer(true, 'C5'));
        check('G4 handback', G4, () => pointer(false, 'C5'));
        check('G4 final release', G4, () => midi(false, G4), true);
        check('pointer G4 short press', G4, () => pointer(true, 'G4'));
        check('pointer G4 short release', G4, () => pointer(false, 'G4'), true);
        check('QWERTY A4 retrigger', A4, () => qwerty(true, 'h'));
        check('QWERTY A4 release', A4, () => qwerty(false, 'h'), true);
      }
      const count = readiness.filterEvents.length;
      await wait(500);
      assert(readiness.filterEvents.length === count, 'no attacks after former timer deadline');
      assert(record.connections.length === before, 'note events preserve routing');
    }
    await assertSilent(record, 'filter timing final silence');
  } else if (scenario.startsWith('panic')) {
    midi(true, C4, 0, 1); midi(true, G4); midi(true, C5);
    panic(123); await assertPublished('C4', 'pending panic preserves the other channel');
    record = await powerOn(); await until(() => attacks().length, 'panic readiness attack');
    // Exclude the filter startup transition from the analysed pitch window.
    await settle(record);
    if (scenario === 'panic') await assertPitch(record, C4, 'only unaffected pending channel replays');
    const outgoing = new Map();
    for (const [from, to] of record.connections) {
      if (!outgoing.has(from)) outgoing.set(from, new Set()); outgoing.get(from).add(to);
    }
    const vca = [...outgoing].find(([node, targets]) => node instanceof GainNode && targets.size === 3 && [...targets].every(target => target instanceof GainNode))?.[0];
    assert(vca, 'identify real VCA by its dry/delay/reverb routing');
    const dryMeter = record.context.createAnalyser(); dryMeter.fftSize = record.meter.fftSize; vca.connect(dryMeter);
    const dryRms = () => { const a = new Float32Array(dryMeter.fftSize); dryMeter.getFloatTimeDomainData(a); return Math.sqrt(a.reduce((sum, v) => sum + v*v, 0) / a.length); };
    midi(false, C4, 0, 1); panic(120, 0, 1); if (scenario !== 'panic') { await settle(record); assert(dryRms() === 0, 'pending survivor VCA cut'); }
    else await assertSilent(record, 'CC120 cuts the pending survivor release');
    if (scenario !== 'panic') {
      await until(() => scenario === 'panic-reverb'
        ? record.connections.some(([node]) => node instanceof ConvolverNode)
        : record.connections.some(([node]) => node instanceof AudioWorkletNode && node.parameters.has('delayTime')), 'shared effects ready');
      midi(true, G4); await wait(1200); await settle(record);
      assert(dryRms() > 0 && rms(record) > 0, 'effects test has an audible held voice');
      const connections = record.connections.length;
      panic(120); await settle(record);
      assert(vca.gain.value === 0 && dryRms() === 0, 'CC120 closes real VCA');
      const tail = rms(record); assert(tail > 0, 'shared effects continue after voice cutoff');
      assert(record.connections.length === connections, 'panic cannot rebuild effects routing');
      checks.push({ label: `CC120 retains shared ${scenario === 'panic-reverb' ? 'reverb' : 'delay'} tail`, vca: vca.gain.value, dryRms: dryRms(), outputRms: tail });
      await assertPublished(null, 'effects panic publication');
    } else {
      midi(true, G4); await assertPitch(record, G4, 'normal note before CC123');
      panic(123); await settle(record);
      assert(vca.gain.value > 0 && rms(record) > 0, 'CC123 uses normal release');
      checks.push({ label: 'CC123 normal release', vca: vca.gain.value, rms: rms(record) });
      panic(120); await assertSilent(record, 'CC120 cuts its already released tail');
      await assertPublished(null, 'tail panic publication');
      midi(true, G4, 1); midi(true, G4, 0, 15); midi(true, G4);
      panic(120); await assertPitch(record, G4, 'handback to same pitch on channel 16');
      panic(123, 0, 15); await assertPitch(record, G4, 'handback to same pitch on another device');
      pointer(true, 'C5'); midi(true, A4); panic(120); await assertPitch(record, C5, 'panic handback to pointer');
      pointer(false, 'C5'); qwerty(true, 'h'); midi(true, C5); panic(123); await assertPitch(record, A4, 'panic handback to QWERTY');
      qwerty(false, 'h'); await assertPitch(record, G4, 'unaffected device priority preserved');
      const stale = readiness.inputs[0].onmidimessage;
      connect('disconnected'); connect('connected'); midi(true, C5);
      stale({ data: new Uint8Array([0xb0, 120, 0]) }); await assertPitch(record, C5, 'stale panic is inert after reconnect');
      const connections = record.connections.length;
      for (let i = 0; i < 100; i++) { midi(true, C4 + i % 12, 0, i % 16); panic(i % 2 ? 120 : 123, 0, i % 16); }
      assert(record.connections.length === connections, '100 panic sequences preserve connections');
      panic(120); midi(false, G4, 1); panic(120, 1); await assertSilent(record, 'all scoped voices finally terminate');
      midi(true, C5); await assertPitch(record, C5, 'subsequent normal playback');
      panic(120); panic(120); await assertSilent(record, 'repeated panic remains silent');
    }
  } else if (scenario.startsWith('volume:')) {
    record = await powerOn();
    const fine = [2, -1, 0][Number(scenario.split(':')[1]) - 1];
    midi(true, G4); await until(() => attacks().length, 'volume URL filter readiness');
    await assertPitch(record, G4, 'malformed URL initializes and sounds', fine);
    midi(false, G4); await assertSilent(record, 'malformed URL releases');
    midi(true, C5); await assertPitch(record, C5, 'subsequent note remains playable', fine);
    midi(false, C5); await assertSilent(record, 'subsequent note releases');
  } else if (scenario === 'held') {
    midi(true, C4); midi(true, C5); midi(true, G4);
    record = await powerOn(); await until(() => attacks().length, 'replayed filter attack');
    await assertPitch(record, G4, 'last held MIDI note sounds at readiness'); assertAttacks([G4], 'readiness');
    qwerty(true, 'h'); await assertPitch(record, A4, 'QWERTY overlap'); qwerty(false, 'h'); await assertPitch(record, G4, 'QWERTY handback');
    pointer(true, 'C5'); await assertPitch(record, C5, 'pointer overlap'); pointer(false, 'C5'); await assertPitch(record, G4, 'pointer handback');
    midi(false, G4); await assertPitch(record, C5, 'handback to pre-ready C5');
    button().click(); await until(() => record.context.state === 'suspended', 'power off'); await wait(50);
    button().click(); await until(() => record.context.state === 'running', 'power on'); await assertPitch(record, C5, 'held note continues over a power cycle');
    midi(false, C5); await assertPitch(record, C4, 'handback to pre-ready C4');
    assertAttacks([G4, A4, G4, C5, G4, C5, C4], 'complete session');
    midi(false, C4); await assertSilent(record, 'final release');
    assert(readiness.filterEvents.filter(e => e.envelopeRelease).length === 1, 'exactly one filter release');
  } else if (scenario === 'released') {
    midi(true, G4); midi(true, C5); midi(false, C5); midi(true, G4); midi(false, G4);
    record = await powerOn(); await assertSilent(record, 'released notes stay silent'); await wait(500);
    assert(readiness.filterEvents.length === 0, 'no filter events for released notes'); await assertSilent(record, 'still silent later');
    midi(true, G4); await assertPitch(record, G4, 'a new note still plays'); midi(false, G4); await assertSilent(record, 'new note releases');
  } else if (scenario === 'filter') {
    midi(true, C4); midi(true, C5);
    record = await powerOn(); await until(() => readiness.filterHeld, 'filter download held');
    await assertPitch(record, C5, 'sounds before the filter loads'); midi(false, C5); await assertPitch(record, C4, 'handback before the filter loads');
    assert(readiness.filterEvents.length === 0, 'no filter message can exist yet');
    readiness.releaseFilter(); await until(() => attacks().length, 'queued filter attack'); await wait(300);
    assertAttacks([C4], 'only the owned note reaches the late filter');
    await assertPitch(record, C4, 'still sounding through the filter'); midi(false, C4); await assertSilent(record, 'release after late filter');
  } else if (scenario === 'publication') {
    midi(true, G4); record = await powerOn(); await until(() => attacks().length, 'replayed filter attack');
    await assertPitch(record, G4, 'held note before closure');
    await assertPublished('G4', 'held ownership is published');
    button().click(); await until(() => record.context.state === 'suspended', 'power off');
    await assertPublished('G4', 'power off preserves held publication');
    button().click(); await until(() => record.context.state === 'running', 'power on');
    await assertPublished('G4', 'power on preserves held publication');
    await record.context.close();
    await assertPublished(null, 'native context closure clears published ownership');
  } else if (scenario === 'disconnect') {
    midi(true, C5); midi(true, C4, 1); midi(true, G4);
    const retired = readiness.inputs[0], lateMessage = retired.onmidimessage;
    connect('disconnected'); assert(retired.onmidimessage === null, 'disconnect detaches the input');
    lateMessage({ data: new Uint8Array([0x90, C5, 100]) });
    record = await powerOn(); await until(() => readiness.filterHeld, 'filter download held');
    await assertPitch(record, C4, 'only the connected input sounds at readiness');
    connect('connected', 0, true); midi(true, G4); await assertPitch(record, G4, 'fresh same-ID input plays while the filter loads');
    connect('disconnected'); await assertPitch(record, C4, 'handback after a disconnect while the filter loads');
    readiness.releaseFilter(); await until(() => attacks().length, 'queued filter attack'); await wait(300); assertAttacks([C4], 'late filter');
    connect('connected', 0, true);
    readiness.access.onstatechange({ port: retired }); // Late event for the old object.
    midi(true, C5); midi(true, G4); await assertPitch(record, G4, 'normal playback'); connect('disconnected');
    await assertPitch(record, C4, 'one handback, skipping the other lost note'); assertAttacks([C4, C5, G4, C4], 'active input disconnected');
    connect('connected'); midi(true, G4); qwerty(true, 'h'); await assertPitch(record, A4, 'QWERTY is active'); connect('disconnected');
    await assertPitch(record, A4, 'inactive input disconnected'); assertAttacks([C4, C5, G4, C4, G4, A4], 'inactive input disconnected'); assert(releases() === 0, 'no release yet');
    qwerty(false, 'h'); await assertPitch(record, C4, 'handback to the connected input');
    connect('disconnected', 1); await assertSilent(record, 'last input disconnected'); assert(releases() === 1, 'exactly one filter release');
    connect('connected', 0, true); connect('connected', 1, true);
    midi(true, G4); const count = attacks().length; midi(true, G4, 1);
    await assertPitch(record, G4, 'same pitch has two device owners'); assert(attacks().length === count + 1, 'second input retriggers once');
    const stale = readiness.inputs[0].onmidimessage; connect('disconnected');
    stale({ data: new Uint8Array([0x90, C5, 100]) });
    await assertPitch(record, G4, 'one disconnected owner leaves the other sounding');
    connect('disconnected', 1); connect('disconnected', 1);
    await assertSilent(record, 'both owners disconnected'); assert(releases() === 2, 'one additional release, repeated disconnect ignored');
  } else if (scenario === 'orphan') {
    midi(true, C4); connect('disconnected'); connect('connected'); midi(true, G4);
    button().click(); await until(() => readiness.contexts[0], 'context created'); assert(readiness.contexts[0].voices.length === 0, 'the instrument is still initializing');
    connect('disconnected'); await until(() => readiness.contexts[0].voices.length === 3, 'first graph'); record = readiness.contexts[0]; await wait(500);
    await assertSilent(record, 'lost notes stay silent at readiness'); assert(readiness.filterEvents.length === 0, 'no filter events for lost notes');
    connect('connected'); midi(true, G4); await assertPitch(record, G4, 'the same key plays after reconnecting'); midi(false, G4); await assertSilent(record, 'and releases');
  } else {
    midi(true, G4); record = await powerOn(); await until(() => attacks().length, 'replayed filter attack');
    record.meter.fftSize = 32768;
    const [, range = '8', tuneText = '0', masterText = '0', bendText = '50', modText = '0'] = scenario.split(':');
    const tune = Number(tuneText), master = Number(masterText), bend = (Number(bendText) - 50) * 4, modulation = Number(modText) ? 150 : 0;
    const factor = { '32': .25, '16': .5, '8': 1, '4': 2, '2': 4, lo: 1 / 128 }[range];
    const fixed = Math.max(20, 440 * 2 ** (tune * 3 / 8 + master / 12)) * factor * 2 ** ((bend + modulation) / 1200);
    await assertPitch(record, 69 + 12 * Math.log2(fixed / 440), 'keyboard-off OSC3 sounds its fixed application pitch', 0);
    const toggle = document.querySelector('[aria-label="Osc. 3 Control"]'); assert(toggle, 'OSC3 control switch'); toggle.click();
    await assertPitch(record, G4 + tune + master + 12 * Math.log2(factor), 'OSC3 joins at the replayed pitch', bend + modulation); assertAttacks([G4], 'activation does not retrigger');
    midi(false, G4); await assertSilent(record, 'OSC3 releases');
  }
  assert(readiness.contexts.length === 1 && record.voices.length === 3 && record.controls.length === 3 && record.stops === 0, 'one graph, three voices, three control sources');
  assert(readiness.errors.length === 0, 'page errors: ' + readiness.errors.join('; '));
  return { scenario, rate: record.context.sampleRate, checks, publicationChecks, filterAttacks: attacks() };
};

const patch = scenario => {
  const params = new URLSearchParams({ loudness_attack: '0', loudness_decay: '0', loudness_sustain: '10', decay_switch: 'false', filter_type: 'huovilainen', filter_cutoff: '-2', filter_emphasis: '0', filter_contour: '5', filter_attack: '0', filter_decay: '0', filter_sustain: '10', filter_mod_on: 'false', osc_mod_on: 'false',
    glide_on: 'false', master_tune: '0', effects_enabled: 'false', mix_noise_enabled: 'false', mix_noise_vol: '0', mix_noise_type: 'white', osc3_control: 'false', osc3_filter_eg: 'true', keyboard_control1: 'true', keyboard_control2: 'true' });
  for (const n of [1, 2, 3]) for (const [key, value] of Object.entries({ waveform: 'triangle', freq: '0', range: '8', enabled: String(n === (scenario.startsWith('volume:') ? Number(scenario.split(':')[1]) : scenario.startsWith('osc3') ? 3 : 1)), volume: '5' })) params.set(`osc${n}_${key}`, value);
  if (scenario.startsWith('osc3:')) {
    const [, range, frequency, master, bend, modulation] = scenario.split(':');
    for (const [key, value] of Object.entries({ lfo_waveform: 'triangle', osc3_range: range, osc3_freq: frequency, master_tune: master, pitch_wheel: bend, osc_mod_on: String(Boolean(Number(modulation))), mod_wheel: modulation, mod_mix: '0' })) params.set(key, value);
  }
  if (scenario.startsWith('volume:')) { const [, n, value] = scenario.split(':'); params.set(`osc${n}_volume`, value); if (n === '3') params.set('osc3_control', 'true'); }
  if (scenario.startsWith('panic')) params.set('loudness_decay', '10');
  if (['panic-delay', 'panic-reverb'].includes(scenario)) for (const [key, value] of Object.entries({ effects_enabled: 'true', effects_volume: '7', delay_enabled: String(scenario === 'panic-delay'), delay_mix: '5', delay_time: '1', delay_feedback: '7', reverb_enabled: String(scenario === 'panic-reverb'), reverb_mix: '5', reverb_tone: '5' })) params.set(key, value);
  if (scenario.startsWith('filter-timing')) { params.set('filter_timing', '1'); params.set('filter_mod_on', String(scenario.endsWith('-on'))); }
  if (scenario.includes('pending') || ['filter', 'disconnect'].includes(scenario)) params.set('hold_filter', '1');
  return params;
};
const scenarios = process.argv.includes('--powered-off') ? ['power-policy'] : process.argv.includes('--lo') ? ['osc3:lo:0:0:50:0'] : process.argv.includes('--osc3') ? ['osc3', 'osc3:8:-8:0:50:0', 'osc3:8:8:0:50:0', 'osc3:8:-12:0:50:0', 'osc3:8:12:0:50:0', 'osc3:32:0:0:50:0', 'osc3:2:0:0:50:0', 'osc3:8:4:1:75:0', 'osc3:8:4:1:75:100'] : process.argv.includes('--filter-timing') ? ['filter-timing-off', 'filter-timing-on', 'filter-timing-pending-held-off', 'filter-timing-pending-held-on', 'filter-timing-pending-released-off', 'filter-timing-pending-released-on'] : process.argv.includes('--panic') ? ['panic', 'panic-delay', 'panic-reverb'] : process.argv.includes('--volume-urls')
  ? [1, 2, 3].flatMap(n => ['bad', 'NaN', 'Infinity', '', '-1', '11', '7junk'].map(value => `volume:${n}:${value}`))
  : ['held', 'released', 'filter', 'osc3', 'disconnect', 'orphan', 'publication', 'power-policy'];
const results = [];
let failed = false;
try {
  for (const rate of rates.length ? rates : [44100, 48000, 96000]) for (const scenario of scenarios) {
    const injection = await send('Page.addScriptToEvaluateOnNewDocument', { source: instrument(rate) });
    await send('Page.navigate', { url: `${app}?${patch(scenario)}` });
    await new Promise(r => setTimeout(r, 500));
    const response = await send('Runtime.evaluate', { expression: `(${page.toString()})(${JSON.stringify(scenario)})`, awaitPromise: true, returnByValue: true });
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier });
    const error = response.exceptionDetails?.exception?.description;
    failed ||= Boolean(error) || response.result.value?.rate !== rate;
    results.push(error ? { scenario, rate, error } : response.result.value);
  }
} finally { clearTimeout(watchdog); await send('Page.navigate', { url: 'about:blank' }); ws.close(); }
fs.writeFileSync(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? '/tmp/minimoog-midi-readiness.json', JSON.stringify(results, null, 2));
for (const result of results) console.log(result.rate, result.scenario, result.error ? `FAIL ${result.error.split('\n')[0]}` : `ok, ${result.checks.length} ${result.scenario.startsWith('filter-timing') ? 'message/silence' : 'rendered'} checks`);
if (failed) process.exitCode = 1;
