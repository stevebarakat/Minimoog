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
  const React = (await import('/node_modules/.vite/deps/react.js')).default;
  const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
  const factoryText = await (await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
  // Match Vite's actual dependency identity, including any HMR query.
  const storeUrl = factoryText.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];
  const { useSynthStore } = await import(storeUrl);
  const { useOscillatorFactory } = await import('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
  const { createBaseOscillator } = await import('/src/components/OscillatorBank/audio/baseOscillator.ts');
  const { useEnvelopes } = await import('/src/components/Minimoog/hooks/useEnvelopes.ts');
  const { useModulationManager } = await import('/src/components/Minimoog/hooks/useModulationManager.ts');
  const { mapEnvelopeTime } = await import('/src/utils/paramMappingUtils.ts');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const result = { userAgent: navigator.userAgent, checks: [] };
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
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
    const mixer = ctx.createGain(), vca = ctx.createGain();
    vca.gain.setValueAtTime(0, ctx.currentTime);
    const scheduledZeroGetter = vca.gain.value;
    const meter = ctx.createAnalyser(); meter.fftSize = 512;
    mixer.connect(vca).connect(meter);
    const silent = ctx.createGain(); silent.gain.value = 0;
    meter.connect(silent).connect(ctx.destination);
    const dc = ctx.createConstantSource(); dc.offset.value = 1; dc.connect(mixer); dc.start();
    const vcaWrites = [];
    for (const method of ['setValueAtTime', 'linearRampToValueAtTime']) {
      const original = vca.gain[method].bind(vca.gain);
      vca.gain[method] = (...args) => { vcaWrites.push({ method, args, now: ctx.currentTime }); return original(...args); };
    }
    const oscillators = [];
    const originalCreate = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => { const node = originalCreate(); oscillators.push(node); return node; };
    const div = document.body.appendChild(document.createElement('div'));
    const root = createRoot(div);
    let h, ready, renders = 0;
    const initialized = new Promise(resolve => { ready = resolve; });
    function Harness() {
      const manager = useModulationManager(ctx);
      const setSignal = manager.setModSignalFunction;
      React.useEffect(() => setSignal(() => 1), [setSignal]);
      const config = key => ({ oscillatorKey: key, detuneCents: 0, volumeBoost: 1, oscillatorModulation: manager,
        createOscillator: (p, output) => createBaseOscillator(p, () => { throw new Error('standard waves only'); }, output) });
      const a = useOscillatorFactory(ctx, mixer, config('oscillator1'));
      const b = useOscillatorFactory(ctx, mixer, config('oscillator2'));
      const c = useOscillatorFactory(ctx, mixer, config('oscillator3'));
      const synth = useEnvelopes({ audioContext: ctx, loudnessEnvelopeGain: vca, osc1: a, osc2: b, osc3: c, filterNode: null, filterEnvelope: null });
      React.useEffect(() => { h = { a, synth, render: ++renders }; ready(); });
      return null;
    }
    // No StrictMode cleanup that would incidentally seed the model with zero.
    root.render(React.createElement(Harness)); await initialized;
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
    await ctx.resume(); await waitAudio(.05);
    const idleRms = rms();
    const firstAt = ctx.currentTime;
    const writesBefore = vcaWrites.length;
    h.synth.triggerAttack('A4'); await waitAudio(.05);
    const firstRms = rms(), firstElapsed = ctx.currentTime - firstAt;
    const firstWrites = vcaWrites.slice(writesBefore);
    const correctUpperGain = firstElapsed / mapEnvelopeTime(5);
    result.checks.push({ finding: 1, requestedRate, actualRate: ctx.sampleRate, scheduledZeroGetter, idleRms,
      firstElapsed, correctUpperGain, firstRms, firstWrites,
      reproduced: scheduledZeroGetter === 1 && idleRms === 0 && firstRms > correctUpperGain });
    assert(idleRms === 0, 'DC idle must be silent before first note');
    await waitAudio(mapEnvelopeTime(5) * 2);
    h.synth.triggerRelease(); await waitAudio(.1);
    const tailBeforeSuspend = rms();
    await ctx.suspend(); const frozenTime = ctx.currentTime;
    // Longer wall time than the entire release; the audio timeline is paused.
    await wait(mapEnvelopeTime(5) * 1000 + 100);
    const timeAfterWallWait = ctx.currentTime;
    await ctx.resume(); await waitAudio(512 / ctx.sampleRate);
    const tailAfterResume = rms();
    result.checks.push({ finding: 7, requestedRate, actualRate: ctx.sampleRate, tailBeforeSuspend, frozenTime,
      timeAfterWallWait, tailAfterResume, reproduced: tailBeforeSuspend > 0 && tailAfterResume > 0 && frozenTime === timeAfterWallWait });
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
    result.checks.push({ finding: 2, requestedRate, actualRate: ctx.sampleRate, beforeBend, afterBend, expectedTrajectory,
      bentDestination, originalDeadline, replacementDeadline, measuredHz,
      reproduced: replacementDeadline < originalDeadline && Math.abs(afterBend - bentDestination) < .001 });
    await patch({ glideOn: false, pitchWheel: 50, oscillatorModulationOn: true, modWheel: 100 });
    h.synth.triggerAttack('A4'); await waitAudio(meter.fftSize / ctx.sampleRate + .04);
    const detune = h.a.getNode().detune;
    const atRest = detune.value, atRestHz = measureTone();
    const detuneWrites = [], observations = [];
    const originalDetuneSet = detune.setValueAtTime.bind(detune);
    detune.setValueAtTime = (...args) => { detuneWrites.push({ args, wallTime: performance.now(), audioTime: ctx.currentTime }); return originalDetuneSet(...args); };
    for (const depth of [95, 90, 85, 80, 75, 70, 65, 60]) {
      await patch({ modWheel: depth }); await wait(8);
      observations.push({ depth, detune: detune.value, effectiveHz: frequency.value * 2 ** (detune.value / 1200) });
    }
    const movingHz = measureTone();
    await waitAudio(meter.fftSize / ctx.sampleRate + .04);
    const afterMoving = detune.value, afterMovingHz = measureTone();
    result.checks.push({ finding: 3, requestedRate, actualRate: ctx.sampleRate, atRest, atRestHz, observations, movingHz, afterMoving, afterMovingHz, detuneWrites,
      reproduced: atRest > 0 && observations.every(observation => observation.detune === 0) && afterMoving > 0,
      note: 'Constant nonzero modulation signal isolates depth-edit registration; native parameter traces and rendered tone zero crossings, not a listening test.' });
    // Independently establish the native finite-value contract used by #6.
    let invalidParamError;
    try { vca.gain.setValueAtTime(NaN, ctx.currentTime); } catch (error) { invalidParamError = `${error.name}: ${error.message}`; }
    result.checks.push({ finding: 6, requestedRate, invalidParamError, reproduced: Boolean(invalidParamError), note: 'Native parameter validation only; React effect escape is covered by the integration diagnostic.' });
    assert(oscillators.length === 3, 'No per-note oscillator creation during audit');
    root.unmount(); mixer.disconnect(); vca.disconnect(); meter.disconnect(); silent.disconnect();
    await ctx.close(); div.remove();
  }
  return result;
};
try {
  const response = await send('Runtime.evaluate', { expression: `(${browserRun.toString()})()`, awaitPromise: true, returnByValue: true });
  fs.writeFileSync(process.argv[2] ?? '/tmp/voice-architecture-native.json', JSON.stringify(response, null, 2));
  console.log(JSON.stringify(response, null, 2));
  if (response.exceptionDetails) process.exitCode = 1;
  await send('Page.navigate', { url: 'about:blank' });
} finally { clearTimeout(watchdog); ws.close(); }
