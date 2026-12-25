// Investigation only: native control traces and rendered samples for the
// architectural audit. Known defects are reported, not hidden by a failing
// first assertion. No hardware output (the final sink has gain zero).
import fs from 'node:fs';
const endpoint = process.env.VOICE_BROWSER_URL ?? 'http://127.0.0.1:9224';
const targets = await (await fetch(`${endpoint}/json`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (!message.id) return;
  const request = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) request.reject(message.error);
  else request.resolve(message.result);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const key = ++id;
  pending.set(key, { resolve, reject });
  ws.send(JSON.stringify({ id: key, method, params }));
});
const watchdog = setTimeout(() => {
  console.error('Native audit timed out; check for page reload or stalled audio clock');
  ws.close();
  process.exitCode = 1;
}, 120000);
watchdog.unref();
await send('Page.enable');
await send('Page.navigate', { url: process.env.VOICE_APP_URL ?? 'http://localhost:5173/' });
await new Promise(resolve => setTimeout(resolve, 1500));
const browserRun = async () => {
  const factoryText = await (await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
  // Match the hook's optimized dependency identity, including Vite's version.
  const reactUrl = factoryText.match(/from ["']([^"']*deps\/react\.js[^"']*)["']/)[1];
  const React = (await import(reactUrl)).default;
  const { createRoot } = (await import(reactUrl.replace('react.js', 'react-dom_client.js'))).default;
  // Match Vite's actual dependency identity, including any HMR query.
  const storeUrl = factoryText.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];
  const { useSynthStore } = await import(storeUrl);
  const { useOscillatorFactory } = await import('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
  const { createBaseOscillator } = await import('/src/components/OscillatorBank/audio/baseOscillator.ts');
  const { useCoreAudioNodes } = await import('/src/components/Minimoog/hooks/useCoreAudioNodes.ts');
  const { useAudioContextManagement } = await import('/src/components/Minimoog/hooks/useAudioContextManagement.ts');
  const { ToastContext } = await import('/src/components/Toast/hooks/useToast.ts');
  const { useEnvelopes } = await import('/src/components/Minimoog/hooks/useEnvelopes.ts');
  const { useModulationManager } = await import('/src/components/Minimoog/hooks/useModulationManager.ts');
  const { mapEnvelopeTime } = await import('/src/utils/paramMappingUtils.ts');
  const { RecordingParam } = await import('/src/test/recordingAudioParam.ts');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const result = { userAgent: navigator.userAgent, checks: [], paramModel: [] };
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  // Compare the shared schedule oracle with native rendered samples, rather
  // than validating the model only against its own predictions in unit tests.
  const modelCases = [
    { name: 'hold interrupted ramp', steps: [['setValueAtTime', 0, 0], ['linearRampToValueAtTime', 1, .5], ['cancelAndHoldAtTime', .25], ['linearRampToValueAtTime', 0, .75]] },
    { name: 'cancel future ramp', steps: [['setValueAtTime', .25, 0], ['linearRampToValueAtTime', 1, .5], ['cancelScheduledValues', .25]] },
    { name: 'same-time ramp ordering', steps: [['setValueAtTime', 0, 0], ['linearRampToValueAtTime', 1, .5], ['linearRampToValueAtTime', .5, .5]] },
    { name: 'direct value setter', steps: [['value', .25], ['linearRampToValueAtTime', .75, .5]] },
    { name: 'implicit ramp and published getter', steps: [['linearRampToValueAtTime', 0, 2]] },
    { name: 'setter during a paused ramp', steps: [['setValueAtTime', 0, 0], ['linearRampToValueAtTime', 1, .5]], edit: true },
  ];
  for (const rate of [44100, 48000, 96000]) for (const test of modelCases) {
    const ctx = new OfflineAudioContext(1, rate, rate);
    const source = ctx.createConstantSource(), gain = ctx.createGain();
    source.connect(gain).connect(ctx.destination); source.start();
    const model = new RecordingParam(() => ctx.currentTime, 1);
    for (const [method, ...args] of test.steps) {
      if (method === 'value') { gain.gain.value = args[0]; model.value = args[0]; }
      else { gain.gain[method](...args); model[method](...args); }
    }
    const queuedGetter = gain.gain.value;
    assert(queuedGetter === model.value, `${test.name}: synchronous getter contract`);
    let changedAt = 0;
    const suspended = test.edit ? ctx.suspend(.25) : null;
    const rendered = ctx.startRendering();
    if (suspended) {
      await suspended;
      changedAt = ctx.currentTime;
      gain.gain.value = .25; model.value = .25;
      assert(gain.gain.value === .25 && model.value === .25, 'direct setter publishes synchronously during suspension');
      await ctx.resume();
    }
    const buffer = await rendered, samples = buffer.getChannelData(0);
    let maxError = 0;
    // Past samples cannot be retroactively changed by later control edits.
    // For a dynamic edit compare its future schedule, not historical samples
    // re-evaluated using the final event list.
    for (let frame = Math.ceil(changedAt * rate); frame < samples.length; frame++) {
      const expected = model.at(frame / rate), error = Math.abs(samples[frame] - expected);
      maxError = Math.max(maxError, error);
      const float32Bound = 2 ** -23 * Math.max(1, Math.abs(expected));
      assert(error <= float32Bound, `${test.name} at ${rate}, frame ${frame}: ${samples[frame]} vs ${expected}`);
    }
    // Chromium currently exposes the last sample in the processed block,
    // including padded frames in an offline render's final partial block.
    const publishedTime = (Math.ceil(rate / 128) * 128 - 1) / rate;
    model.publish(publishedTime);
    assert(Math.abs(gain.gain.value - model.value) <= 2 ** -23, `${test.name}: render-published getter`);
    result.paramModel.push({ rate, name: test.name, queuedGetter, changedAt, maxError,
      nativePublished: gain.gain.value, modelPublished: model.value, publishedTime });
    source.disconnect(); gain.disconnect();
  }
  for (const requestedRate of [44100, 48000, 96000]) {
    const previous = useSynthStore.getState();
    useSynthStore.setState({ masterTune: 0, pitchWheel: 50, oscillatorModulationOn: false, modWheel: 0,
      glideOn: false, glideTime: 10, loudnessAttack: 5, loudnessDecay: 5, loudnessSustain: 8,
      decaySwitchOn: true, osc3Control: true,
      oscillator1: { ...previous.oscillator1, enabled: false, volume: 5, waveform: 'triangle', frequency: 0, range: '8' },
      oscillator2: { ...previous.oscillator2, enabled: false },
      oscillator3: { ...previous.oscillator3, enabled: false } });
    const ctx = new AudioContext({ sampleRate: requestedRate });
    await ctx.suspend();
    const controlEdges = new Map(), controls = new Set();
    for (const method of ['createGain', 'createConstantSource']) {
      const create = ctx[method].bind(ctx);
      ctx[method] = () => {
        const node = create(); controlEdges.set(node, new Set());
        if (method === 'createConstantSource') controls.add(node);
        const connect = node.connect.bind(node), disconnect = node.disconnect.bind(node);
        node.connect = (...args) => { const value = connect(...args); controlEdges.get(node).add(args[0]); return value; };
        node.disconnect = () => { disconnect(); controlEdges.get(node).clear(); };
        return node;
      };
    }
    const output = node => controls.has(node) ? computed(node.offset) : [...controlEdges].filter(([,targets]) => targets.has(node)).reduce((sum,[source]) => sum + output(source), 0) * computed(node.gain);
    const computed = param => param.value + [...controlEdges].filter(([,targets]) => targets.has(param)).reduce((sum,[source]) => sum + output(source), 0);
    let mixer, vca;
    const meter = ctx.createAnalyser(); meter.fftSize = 512;
    const silent = ctx.createGain(); silent.gain.value = 0;
    meter.connect(silent).connect(ctx.destination);
    const dc = ctx.createConstantSource(); dc.offset.value = 1; dc.start();
    const vcaWrites = [];
    const oscillators = [];
    const originalCreate = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => { const node = originalCreate(); oscillators.push(node); return node; };
    const div = document.body.appendChild(document.createElement('div'));
    const root = createRoot(div);
    let h, ready, renders = 0;
    const initialized = new Promise(resolve => { ready = resolve; });
    function Harness() {
      const core = useCoreAudioNodes(ctx);
      const power = useAudioContextManagement();
      mixer = core.mixerNode; vca = core.loudnessEnvelopeGain;
      const manager = useModulationManager(ctx);
      const setSignal = manager.setModSignalFunction;
      React.useEffect(() => setSignal(() => 1), [setSignal]);
      const config = key => ({ oscillatorKey: key, detuneCents: 0, volumeBoost: 1, oscillatorModulation: manager,
        createOscillator: (p, output) => createBaseOscillator(p, () => { throw new Error('standard waves only'); }, output) });
      const a = useOscillatorFactory(ctx, mixer, config('oscillator1'));
      const b = useOscillatorFactory(ctx, mixer, config('oscillator2'));
      const c = useOscillatorFactory(ctx, mixer, config('oscillator3'));
      const synth = useEnvelopes({ audioContext: ctx, loudnessEnvelopeGain: vca, osc1: a, osc2: b, osc3: c, filterNode: null, filterEnvelope: null });
      React.useEffect(() => { h = { a, b, c, synth, power, render: ++renders }; if (vca && a.getNode()) ready(); });
      return null;
    }
    // No StrictMode cleanup that would incidentally seed the model with zero.
    root.render(React.createElement(ToastContext.Provider, { value: { showToast() {}, closeToast() {} } }, React.createElement(Harness))); await initialized;
    const scheduledZeroGetter = vca.gain.value;
    mixer.connect(vca).connect(meter); dc.connect(mixer);
    for (const method of ['setValueAtTime', 'linearRampToValueAtTime']) {
      const original = vca.gain[method].bind(vca.gain);
      vca.gain[method] = (...args) => { vcaWrites.push({ method, args, now: ctx.currentTime }); return original(...args); };
    }
    const NativeContext = window.AudioContext;
    try {
      window.AudioContext = function () { return ctx; };
      await h.power.onInitialize();
    } finally { window.AudioContext = NativeContext; }
    const powered = performance.now() + 5000;
    while (h.power.audioContext !== ctx) { if (performance.now() > powered) throw new Error('Power initialization failed'); await wait(1); }
    const patch = async values => {
      const before = h.render;
      useSynthStore.setState(values);
      const timeout = performance.now() + 5000;
      while (h.render === before) { if (performance.now() > timeout) throw new Error('React patch stalled'); await wait(0); }
    };
    const waitAudio = async seconds => {
      const deadline = ctx.currentTime + seconds;
      const timeout = performance.now() + 10000;
      while (ctx.currentTime < deadline) { if (performance.now() > timeout) throw new Error('Audio clock stalled'); await wait(2); }
    };
    const samples = () => { const data = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(data); return data; };
    const rms = () => { const data = samples(); return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length); };
    const measureTone = () => {
      const data = samples(), crossings = [];
      for (let i = 1; i < data.length; i++) if (data[i - 1] <= 0 && data[i] > 0) crossings.push(i - 1 - data[i - 1] / (data[i] - data[i - 1]));
      assert(crossings.length > 2, 'Enough native cycles to estimate pitch');
      return (crossings.length - 1) * ctx.sampleRate / (crossings.at(-1) - crossings[0]);
    };
    // A getter publishes a block's last sample, and currentTime advances once
    // per hardware callback, so a paired read can disagree by one callback plus
    // one render block. Real trajectory errors persist; this lag does not grow.
    const readLag = ctx.baseLatency + 128 / ctx.sampleRate;
    assert(readLag > 0 && readLag < .05, `Unusable audio callback size: ${readLag} s`);
    await ctx.resume(); await waitAudio(.05);
    const idleRms = rms();
    const firstAt = ctx.currentTime;
    const writesBefore = vcaWrites.length;
    h.synth.noteOn('A4', 'pointer'); await waitAudio(.05);
    const firstRms = rms(), firstElapsed = ctx.currentTime - firstAt;
    const firstWrites = vcaWrites.slice(writesBefore);
    const correctUpperGain = firstElapsed / mapEnvelopeTime(5);
    await waitAudio(.05);
    const laterRms = rms();
    result.checks.push({ finding: 1, requestedRate, actualRate: ctx.sampleRate, scheduledZeroGetter, idleRms,
      firstElapsed, correctUpperGain, firstRms, laterRms, firstWrites,
      healthy: firstRms > 0 && laterRms > firstRms,
      reproduced: scheduledZeroGetter === 1 && idleRms === 0 && firstRms > correctUpperGain });
    assert(idleRms === 0, 'DC idle must be silent before first note');
    await waitAudio(mapEnvelopeTime(5) * 2);
    h.synth.noteOff('A4', 'pointer'); await waitAudio(.1);
    const tailBeforeSuspend = rms();
    await ctx.suspend();
    const frozenBrowserTime = ctx.currentTime;
    await wait(25); assert(ctx.currentTime === frozenBrowserTime, 'Browser suspension freezes time');
    await ctx.resume(); await waitAudio(512 / ctx.sampleRate);
    const browserResumedTail = rms();
    assert(browserResumedTail > 0, 'Browser suspension preserves an unheld tail');
    await h.power.onDispose(); const frozenTime = ctx.currentTime;
    // Longer wall time than the entire release; the audio timeline is paused.
    await wait(mapEnvelopeTime(5) * 1000 + 100);
    const timeAfterWallWait = ctx.currentTime;
    await h.power.onInitialize(); await waitAudio(512 / ctx.sampleRate);
    const tailAfterResume = rms();
    result.checks.push({ finding: 7, requestedRate, actualRate: ctx.sampleRate, tailBeforeSuspend, frozenTime,
      timeAfterWallWait, tailAfterResume, browserResumedTail,
      healthy: tailBeforeSuspend > 0 && frozenTime === timeAfterWallWait && Number.isFinite(tailAfterResume),
      reproduced: tailBeforeSuspend > 0 && tailAfterResume > 0 && frozenTime === timeAfterWallWait });
    // Finish the tail before using the tone fixture; no second release during suspension.
    await waitAudio(mapEnvelopeTime(5)); dc.stop(); dc.disconnect();
    await patch({ oscillator1: { ...useSynthStore.getState().oscillator1, enabled: true }, glideOn: true });
    h.synth.triggerAttack('A4'); await waitAudio(.01);
    const frequency = h.a.getNode().frequency;
    const pitchWrites = [];
    for (const method of ['setValueAtTime', 'linearRampToValueAtTime']) {
      const original = frequency[method].bind(frequency);
      frequency[method] = (...args) => { pitchWrites.push({ method, args, now: ctx.currentTime }); return original(...args); };
    }
    const glideStart = ctx.currentTime;
    h.synth.triggerAttack('A5');
    const originalDeadline = pitchWrites.find(write => write.method === 'linearRampToValueAtTime').args[1];
    await waitAudio(.5);
    const beforeBend = frequency.value;
    await patch({ pitchWheel: 75 }); await waitAudio(.01);
    const afterBend = frequency.value * 2 ** (h.a.getNode().detune.value / 1200);
    const glideElapsed = ctx.currentTime - glideStart;
    const expectedTrajectory = (220 + 220 * glideElapsed / 2) * 2 ** (100 / 1200);
    const bentDestination = 440 * 2 ** (100 / 1200);
    const replacementDeadline = pitchWrites.filter(write => write.method === 'linearRampToValueAtTime').at(-1).args[1];
    // Actual native waveform frequency: a short analyser window while the
    // original glide should still have more than a second remaining.
    meter.fftSize = 2048; await waitAudio(meter.fftSize / ctx.sampleRate);
    const measuredHz = measureTone();
    await waitAudio(.25);
    const trajectoryElapsed = ctx.currentTime - glideStart;
    const trajectoryPitch = frequency.value * 2 ** (h.a.getNode().detune.value / 1200);
    const trajectoryExpected = (220 + 220 * trajectoryElapsed / 2) * 2 ** (100 / 1200);
    // Bound the read lag in time, converted by the glide's slope, plus Float32 ULP.
    const trajectoryBound = 110 * 2 ** (100 / 1200) * readLag + 2 ** -14;
    await waitAudio(Math.max(0, originalDeadline - ctx.currentTime) + readLag);
    const endpointPitch = frequency.value * 2 ** (h.a.getNode().detune.value / 1200);
    result.checks.push({ finding: 2, requestedRate, actualRate: ctx.sampleRate, beforeBend, afterBend, expectedTrajectory,
      bentDestination, originalDeadline, replacementDeadline, measuredHz,
      trajectoryPitch, trajectoryExpected, trajectoryBound, readLag, endpointPitch,
      reproduced: Math.abs(trajectoryPitch - trajectoryExpected) > trajectoryBound || Math.abs(endpointPitch - bentDestination) > 2 ** -14 });
    await patch({ glideOn: false, pitchWheel: 50, oscillatorModulationOn: true, modWheel: 100 });
    h.synth.triggerAttack('A4'); await waitAudio(meter.fftSize / ctx.sampleRate + .04);
    const detune = h.a.getNode().detune;
    const atRest = computed(detune), atRestHz = measureTone();
    const detuneWrites = [], observations = [];
    const originalDetuneSet = detune.setValueAtTime.bind(detune);
    detune.setValueAtTime = (...args) => { detuneWrites.push({ args, wallTime: performance.now(), audioTime: ctx.currentTime }); return originalDetuneSet(...args); };
    for (const depth of [95, 90, 85, 80, 75, 70, 65, 60]) {
      await patch({ modWheel: depth }); for (let tick = 0; tick < 8; tick++) {
        await wait(1);
        observations.push({ depth, detune: computed(detune), effectiveHz: frequency.value * 2 ** (computed(detune) / 1200) });
      }
    }
    const movingHz = measureTone();
    await waitAudio(meter.fftSize / ctx.sampleRate + .04);
    const afterMoving = computed(detune), afterMovingHz = measureTone();
    // Rendered pitch, so any modulation route counts: 150 cents at full depth
    // and 54 at depth 60. Dead modulation must not pass as "not suppressed".
    const cents = hz => 1200 * Math.log2(hz / 220);
    const restCents = cents(atRestHz), afterCents = cents(afterMovingHz);
    result.checks.push({ finding: 3, requestedRate, actualRate: ctx.sampleRate, restCents, afterCents,
      healthy: Math.abs(restCents - 150) < 1 && Math.abs(afterCents - 54) < 1, atRest, atRestHz, observations, movingHz, afterMoving, afterMovingHz, detuneWrites,
      suppressedFraction: observations.filter(observation => observation.detune === 0).length / observations.length,
      reproduced: atRest > 0 && observations.some(observation => observation.detune === 0) && afterMoving > 0,
      note: 'Constant nonzero modulation signal isolates depth-edit registration; native parameter traces and rendered tone zero crossings, not a listening test.' });
    h.synth.noteOn('A4', 'midi'); await waitAudio(.05);
    await h.power.onDispose(); await wait(25); await h.power.onInitialize(); await waitAudio(.02);
    assert(rms() > 0, 'Held note survives application power cycle');
    h.synth.noteOff('A4', 'midi');
    // Independently establish the native finite-value contract used by #6.
    let invalidParamError;
    try { vca.gain.setValueAtTime(NaN, ctx.currentTime); } catch (error) { invalidParamError = `${error.name}: ${error.message}`; }
    result.checks.push({ finding: 6, requestedRate, invalidParamError, reproduced: Boolean(invalidParamError), note: 'Native parameter validation only; React effect escape is covered by the integration diagnostic.' });
    assert(oscillators.length === 3, `No per-note oscillator creation during audit: ${oscillators.length}`);
    assert([h.a, h.b, h.c].every(voice => oscillators.includes(voice.getNode())), 'Voice identities remain live');
    root.unmount(); mixer.disconnect(); vca.disconnect(); meter.disconnect(); silent.disconnect();
    await ctx.close(); div.remove();
  }
  return result;
};
try {
  const response = await send('Runtime.evaluate', { expression: `(${browserRun.toString()})()`, awaitPromise: true, returnByValue: true });
  fs.writeFileSync(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? '/tmp/voice-architecture-native.json', JSON.stringify(response, null, 2));
  console.log(JSON.stringify(response, null, 2));
  if (response.exceptionDetails) process.exitCode = 1;
  if ((process.argv.includes('--verify') || process.argv.includes('--verify-power')) && !response.exceptionDetails) {
    const selected = response.result.value.checks;
    const checks = process.argv.includes('--verify-power') ? selected.filter(check => check.finding === 7) : selected;
    const defects = checks.filter(check => check.reproduced && check.finding !== 6);
    // Absence of a symptom proves nothing if the feature itself is dead.
    const unhealthy = checks.filter(check => check.healthy === false && !check.reproduced);
    // #6's native finite-value rejection is a platform contract, not a defect.
    if (defects.length) { console.error(`Strict verification found ${defects.length} defect observations`); process.exitCode = 1; }
    if (unhealthy.length) {
      console.error(`Strict verification found ${unhealthy.length} unhealthy results: ${unhealthy.map(check => `#${check.finding} at ${check.requestedRate} Hz`).join(', ')}`);
      process.exitCode = 1;
    }
  }
  await send('Page.navigate', { url: 'about:blank' });
} finally { clearTimeout(watchdog); ws.close(); }
