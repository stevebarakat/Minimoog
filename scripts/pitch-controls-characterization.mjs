// Control-model comparisons and production-hook verification. Offline
// samples and live-hook traces are separate evidence. Live hardware is muted.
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
const browserRun = async (voiceIndex) => {
  const { RecordingControlSignals } = await import('/src/test/recordingControlSignals.ts');
  const { RecordingParam } = await import('/src/test/recordingAudioParam.ts');
  const { LinearAutomation } = await import('/src/utils/linearAutomation.ts');
  const { VoiceFrequency } = await import('/src/components/OscillatorBank/audio/voiceFrequency.ts');
  const { calculateGlideTime } = await import('/src/utils/audioUtils.ts');
  const factoryText = await (await fetch('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts')).text();
  // Match the hook's optimized dependency identity, including Vite's version.
  const reactUrl = factoryText.match(/from ["']([^"']*deps\/react\.js[^"']*)["']/)[1];
  const React = (await import(reactUrl)).default;
  const { createRoot } = (await import(reactUrl.replace('react.js', 'react-dom_client.js'))).default;
  const storeUrl = factoryText.match(/from ["']([^"']*store\/synthStore[^"']*)["']/)[1];
  const { useSynthStore } = await import(storeUrl);
  const { useModulationManager } = await import('/src/components/Minimoog/hooks/useModulationManager.ts');
  const { useOscillatorFactory } = await import('/src/components/OscillatorBank/hooks/useOscillatorFactory.ts');
  const { createBaseOscillator } = await import('/src/components/OscillatorBank/audio/baseOscillator.ts');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (predicate, label) => {
    const end = performance.now() + 10000;
    while (!predicate()) { if (performance.now() > end) throw Error('Timed out: ' + label); await wait(1); }
  };
  const assert = (value, message) => { if (!value) throw Error(message); };
  const report = { userAgent: navigator.userAgent, models: [], interrupted: [], sampling: [], topology: [], legacy: [] };
  for (const rate of [44100, 48000, 96000]) {
    for (const kind of ['depth step', 'depth ramp comparison only', 'hold intrinsic with input', 'multiple inputs', 'sample-held raw waveform']) {
      const ctx = new OfflineAudioContext(1, rate / 5, rate), model = new RecordingControlSignals();
      const schedules = new Map();
      const parameter = (param, initial) => {
        const schedule = new RecordingParam(() => 0, initial); schedules.set(param, schedule); model.registerParam(param, schedule);
        return { set(value, time) { param.setValueAtTime(value, time); schedule.setValueAtTime(value, time); },
          ramp(value, time) { param.linearRampToValueAtTime(value, time); schedule.linearRampToValueAtTime(value, time); },
          hold(time) { param.cancelAndHoldAtTime(time); schedule.cancelAndHoldAtTime(time); } };
      };
      const source = () => {
        const node = ctx.createConstantSource(); model.registerNode(node);
        const offset = parameter(node.offset, 1); model.constant(node, node.offset, () => true); node.start();
        return { node, offset };
      };
      const connect = (node, target) => { node.connect(target); model.connect(node, target); };
      const raw = source(), probe = source(), depth = ctx.createGain();
      model.registerNode(depth); const amount = parameter(depth.gain, 1); model.gain(depth, depth.gain);
      raw.offset.set(1, 0); amount.set(150, 0); probe.offset.set(100, 0);
      connect(raw.node, depth); connect(depth, probe.node.offset); probe.node.connect(ctx.destination);
      if (kind === 'depth step') amount.set(121.5, .05);
      if (kind === 'depth ramp comparison only') amount.ramp(54, .1);
      if (kind === 'hold intrinsic with input') { probe.offset.ramp(-100, .1); probe.offset.hold(.04); probe.offset.ramp(0, .07); }
      if (kind === 'multiple inputs') {
        raw.offset.set(.5, 0); const other = source(); other.offset.set(-.25, 0); connect(other.node, probe.node.offset);
      }
      if (kind === 'sample-held raw waveform') for (let tick = 1; tick < 12; tick++) {
        const time = tick * .016; raw.offset.set(Math.sin(2 * Math.PI * 5 * time), time);
      }
      const queuedIntrinsic = probe.node.offset.value;
      const data = (await ctx.startRendering()).getChannelData(0);
      let maxError = 0;
      // Eight Float32 operations at magnitude <=300 bound the mono sum/product
      // rounding. This is a numerical bound, not a scheduling tolerance.
      const bound = 8 * 2 ** -23 * 300;
      for (let frame = 0; frame < data.length; frame++) {
        const expected = model.computed(probe.node.offset, frame / rate);
        maxError = Math.max(maxError, Math.abs(data[frame] - expected));
        assert(Math.abs(data[frame] - expected) <= bound, `${kind} at ${rate}, frame ${frame}: native ${data[frame]}, oracle ${expected}`);
      }
      const publishedTime = (Math.ceil(data.length / 128) * 128 - 1) / rate;
      const intrinsic = schedules.get(probe.node.offset).at(publishedTime);
      assert(Math.abs(probe.node.offset.value - intrinsic) <= bound, 'Native getter must remain intrinsic with connected inputs');
      const stepFrame = Math.ceil(.05 * rate);
      const step = data[stepFrame] - data[stepFrame - 1];
      if (kind === 'depth step') assert(step === -28.5, 'Unsmoothed depth changes have a real control-signal discontinuity');
      report.models.push({ kind, requestedRate: rate, actualRate: ctx.sampleRate, maxError, bound, queuedIntrinsic,
        publishedIntrinsic: probe.node.offset.value, finalEffective: data.at(-1), step });
      for (const node of model.connections.keys()) node.disconnect();
    }
    // Render the actual production automation helpers, independently of the
    // recording oracle. Native and fallback holds must retain both contributions.
    for (const native of [true, false]) {
      const ctx = new OfflineAudioContext(1, Math.ceil(rate * .02), rate);
      const raw = ctx.createConstantSource(), probe = ctx.createConstantSource(), gain = ctx.createGain();
      raw.offset.value = 1; probe.offset.value = 100; gain.gain.value = 150;
      raw.connect(gain); gain.connect(probe.offset); probe.connect(ctx.destination); raw.start(); probe.start();
      if (!native) for (const param of [probe.offset, gain.gain]) Object.defineProperty(param, 'cancelAndHoldAtTime', { value: undefined });
      const bend = new LinearAutomation(probe.offset, 0, 100), depth = new LinearAutomation(gain.gain, 0, 150);
      bend.ramp(200, .003); depth.ramp(37.5, .003);
      bend.hold(.001); depth.hold(.001); bend.ramp(-100, .004); depth.ramp(0, .004);
      const data = (await ctx.startRendering()).getChannelData(0);
      let maxError = 0;
      for (let frame = 0; frame < data.length; frame++) {
        const t = frame / rate;
        const expected = t < .001 ? 250 + (100 / .003 - 112.5 / .003) * t
          : t < .004 ? (133.33333333333334 + 112.5) + (-100 - 133.33333333333334 - 112.5) * (t - .001) / .003 : -100;
        maxError = Math.max(maxError, Math.abs(data[frame] - expected));
      }
      assert(maxError <= 8 * 2 ** -23 * 300, 'Actual bend/depth hold output matches independent piecewise prediction');
      assert(data.at(-1) === -100, 'Modulation reaches exact zero, leaving only bend');
      report.interrupted.push({ rate, native, kind: 'bend and depth', maxError, final: data.at(-1) });
      raw.disconnect(); gain.disconnect(); probe.disconnect();
    }
    // A native paused render lets the frequency owner receive real currentTime
    // edits one render quantum apart (<3ms at all requested rates).
    for (const native of [true, false]) {
      const ctx = new OfflineAudioContext(1, Math.ceil(rate * 2.2), rate), probe = ctx.createConstantSource();
      probe.offset.value = 440; probe.connect(ctx.destination); probe.start();
      if (!native) Object.defineProperty(probe.offset, 'cancelAndHoldAtTime', { value: undefined });
      const frequency = new VoiceFrequency(probe.offset, ctx, () => .5);
      frequency.setNote(440, .005);
      const paused = ctx.suspend(.01), rendered = ctx.startRendering(); await paused;
      const start = ctx.currentTime, deadline = start + 2;
      frequency.setNote(880, 2);
      const edit = ctx.suspend(start + .5); await ctx.resume(); await edit;
      const first = ctx.currentTime, q1 = 2 ** (1 / 12), q2 = 2 ** (-1 / 12);
      frequency.setTuning(q1);
      const interrupted = ctx.suspend(first + 64 / rate); await ctx.resume(); await interrupted;
      const second = ctx.currentTime;
      assert(second > first && second - first < .003, 'Native tuning edit is interrupted during its 3ms bridge');
      const glide = t => 220 * (1 + Math.min(1, Math.max(0, (t - start) / 2)));
      const held = glide(first) + (glide(first + .003) * q1 - glide(first)) * (second - first) / .003;
      frequency.setTuning(q2); await ctx.resume();
      const data = (await rendered).getChannelData(0);
      let maxError = 0;
      for (let frame = Math.ceil(start * rate); frame < data.length; frame++) {
        const t = frame / rate;
        const expected = t < first ? glide(t) : t < second ? glide(first) + (glide(first + .003) * q1 - glide(first)) * (t - first) / .003
          : t < second + .003 ? held + (glide(second + .003) * q2 - held) * (t - second) / .003 : glide(t) * q2;
        maxError = Math.max(maxError, Math.abs(data[frame] - expected));
      }
      assert(maxError <= 8 * 2 ** -23 * 500, 'Native interrupted tuning retains effective pitch and original glide trajectory');
      assert(Math.abs(data[Math.ceil(deadline * rate)] - 440 * q2) <= 2 ** -14, 'Native frequency reaches original glide deadline');
      report.interrupted.push({ rate, native, kind: 'frequency tuning', first, second, deadline, maxError });
      probe.disconnect();
    }
    // A half-quantum deadline after the edit gives a genuinely near-complete
    // glide at every rate, without pretending the main thread has a 1ms clock.
    for (const native of [true, false]) for (const cents of [-100, 100]) {
      const ctx = new OfflineAudioContext(1, Math.ceil(rate * 2.1), rate), probe = ctx.createConstantSource();
      probe.offset.value = 440; probe.connect(ctx.destination); probe.start();
      if (!native) Object.defineProperty(probe.offset, 'cancelAndHoldAtTime', { value: undefined });
      const frequency = new VoiceFrequency(probe.offset, ctx, () => .5); frequency.setNote(440, .005);
      const paused = ctx.suspend(.01), rendered = ctx.startRendering(); await paused;
      const start = ctx.currentTime, quantum = 128 / rate, blocks = Math.floor(2 / quantum);
      const duration = (blocks + .5) * quantum, deadline = start + duration;
      frequency.setNote(880, duration);
      const close = ctx.suspend(start + (blocks - .25) * quantum); await ctx.resume(); await close;
      const edit = ctx.currentTime, q = 2 ** (cents / 1200), old = 220 * (1 + (edit - start) / duration);
      assert(deadline > edit && deadline - edit < .003, 'Native tuning starts less than 3ms before original deadline');
      const atDeadline = 440 * (1 + (q - 1) * (deadline - edit) / .003);
      frequency.setTuning(q); await ctx.resume(); const data = (await rendered).getChannelData(0);
      let maxError = 0;
      for (let frame = Math.ceil(start * rate); frame < data.length; frame++) {
        const t = frame / rate;
        const expected = t < edit ? 220 * (1 + (t - start) / duration) : t < deadline ? old + (atDeadline - old) * (t - edit) / (deadline - edit)
          : t < edit + .003 ? atDeadline + (440 * q - atDeadline) * (t - deadline) / (edit + .003 - deadline) : 440 * q;
        maxError = Math.max(maxError, Math.abs(data[frame] - expected));
      }
      assert(maxError <= 8 * 2 ** -23 * 500, 'Near-deadline native tuning must split its bridge without delaying glide');
      report.interrupted.push({ rate, native, kind: 'near-deadline tuning', cents, remainingSeconds: deadline - edit, maxError });
      probe.disconnect();
    }
    // Isolated native graph-budget fixture; the production factory/manager
    // topology is independently measured below.
    {
      const ctx = new OfflineAudioContext(1, rate / 5, rate), voices = [], controls = [], gains = [];
      const counts = { voices: 0, controls: 0, gains: 0, starts: 0, controlStarts: 0, connections: 0, voiceStops: 0, controlStops: 0 };
      const liveEdges = new Map();
      for (const [method, kind] of [['createOscillator', 'voices'], ['createConstantSource', 'controls'], ['createGain', 'gains']]) {
        const create = ctx[method].bind(ctx);
        ctx[method] = () => {
          const node = create(); counts[kind]++; liveEdges.set(node, new Set());
          const connect = node.connect.bind(node), disconnect = node.disconnect.bind(node);
          node.connect = (...args) => { const value = connect(...args); counts.connections++; liveEdges.get(node).add(args[0]); return value; };
          node.disconnect = () => { disconnect(); liveEdges.get(node).clear(); };
          if (kind !== 'gains') {
            const start = node.start.bind(node), stop = node.stop.bind(node);
            node.start = (...args) => { start(...args); counts[kind === 'voices' ? 'starts' : 'controlStarts']++; };
            node.stop = (...args) => { stop(...args); counts[kind === 'voices' ? 'voiceStops' : 'controlStops']++; };
          }
          return node;
        };
      }
      for (let lane = 0; lane < 3; lane++) {
        const voice = ctx.createOscillator(), raw = ctx.createConstantSource(), depth = ctx.createGain();
        voice.frequency.value = 220; raw.offset.value = 1; depth.gain.value = 0;
        raw.connect(depth); depth.connect(voice.detune); voice.connect(ctx.destination);
        voice.start(); raw.start();
        voices.push(voice); controls.push(raw); gains.push(depth);
      }
      const before = { ...counts };
      assert(counts.voices === 3 && counts.controls === 3 && counts.gains === 3 && counts.starts === 3 && counts.controlStarts === 3 && counts.connections === 9, 'Native fixture allocation budget');
      for (let edit = 0; edit < 100; edit++) for (let lane = 0; lane < 3; lane++) {
        const at = edit / 1000;
        voices[lane].frequency.setValueAtTime(220 + edit, at);
        voices[lane].detune.setValueAtTime(edit % 2 ? -100 : 100, at);
        gains[lane].gain.setValueAtTime(150 * (edit / 100) ** 2, at);
      }
      assert(JSON.stringify(before) === JSON.stringify(counts), 'Native fixture topology stays flat');
      const rendered = (await ctx.startRendering()).getChannelData(0);
      assert(rendered.every(Number.isFinite), 'Finite native pitch-composition output');
      for (const node of [...voices, ...controls]) { node.stop(); node.disconnect(); }
      for (const gain of gains) gain.disconnect();
      assert([...liveEdges.values()].every(edges => edges.size === 0) && counts.voiceStops === 3 && counts.controlStops === 3, 'All native fixture sources retired and edges disconnected');
      report.topology.push({ rate, ...counts, note: 'Proposed topology fixture; explicit disconnection is not memory profiling.' });
    }
    // The actual manager on a pausable render. Its real 16ms callbacks fire
    // while rendering is held at a chosen quantum, including inside a fade, so
    // a step at disable, during the fade or at re-enable is caught every run.
    for (const native of [true, false]) {
      const quantum = 128 / rate, ctx = new OfflineAudioContext(1, 40 * 128, rate), probe = ctx.createConstantSource();
      // Paused offline contexts report "suspended", which the sampler skips.
      Object.defineProperty(ctx, 'state', { value: 'running' });
      if (!native) {
        const createGain = ctx.createGain.bind(ctx);
        ctx.createGain = () => { const gain = createGain(); Object.defineProperty(gain.gain, 'cancelAndHoldAtTime', { value: undefined }); return gain; };
      }
      probe.offset.value = 0; probe.connect(ctx.destination); probe.start();
      useSynthStore.setState({ oscillatorModulationOn: true, modWheel: 100 });
      let raw = 1, samples = 0, commits = 0, onCommit = () => {};
      const signal = () => { samples++; return raw; }, node = { context: ctx, detune: probe.offset }, errors = [];
      const div = document.body.appendChild(document.createElement('div'));
      const root = createRoot(div, { onUncaughtError: error => errors.push(String(error)) });
      function Lane() {
        const { applyModulation, setModSignalFunction } = useModulationManager(ctx);
        React.useLayoutEffect(() => setModSignalFunction(signal), [setModSignalFunction]);
        React.useEffect(() => applyModulation(node, 'oscillator1'), [applyModulation]);
        React.useEffect(() => { onCommit(); commits++; }); return null;
      }
      root.render(React.createElement(Lane));
      await until(() => { if (errors.length) throw Error(errors.join('\n')); return samples > 0; }, 'first modulation sample');
      // onCommit runs directly after the manager's own depth effect.
      const edit = async (values, inspect) => {
        const before = commits, sampled = samples; let taken = 0;
        onCommit = () => { taken = samples - sampled; inspect?.(); onCommit = () => {}; };
        useSynthStore.setState(values); await until(() => commits > before, 'depth edit'); return taken;
      };
      const pauses = new Map([8, 9, 16, 24, 25, 32].map(index => [index, ctx.suspend(index * quantum)]));
      const rendered = ctx.startRendering(), counts = {};
      const at = async (index, action) => { await pauses.get(index); await action(); await ctx.resume(); };
      let silentFrom = 0;
      await at(8, async () => { await edit({ oscillatorModulationOn: false }, () => { raw = -1; silentFrom = samples; }); await wait(40); });
      await at(9, () => wait(40)); // Still inside the 3ms fade at every rate.
      await at(16, async () => {
        counts.whileSilent = samples - silentFrom;
        await edit({ oscillatorModulationOn: true }, () => { counts.onEnable = samples - silentFrom - counts.whileSilent; });
      });
      await at(24, () => edit({ modWheel: 0 }, () => { raw = 1; silentFrom = samples; }));
      await at(25, () => edit({ modWheel: 100 }, () => { counts.onReversal = samples - silentFrom; raw = -1; }));
      await at(32, () => edit({ modWheel: 50 }));
      const data = (await rendered).getChannelData(0), bound = 8 * 2 ** -23 * 150;
      let maxStep = 0;
      for (let frame = 1; frame < data.length; frame++) maxStep = Math.max(maxStep, Math.abs(data[frame] - data[frame - 1]));
      const slope = 150 / (.003 * rate), silent = data.slice(8 * 128 + Math.ceil(.003 * rate), 16 * 128 + 1);
      assert(counts.whileSilent === 0 && counts.onEnable === 1 && counts.onReversal === 0, `Native sampling policy: ${JSON.stringify(counts)}`);
      assert(maxStep <= slope + bound, `Fade-out and re-enable must stay on the 3ms ramp: step ${maxStep}, slope ${slope}`);
      assert(silent.length > 128 && silent.every(value => value === 0), 'Disabled modulation rests at exact zero');
      assert(data[23 * 128] === -150 && data[31 * 128] === -150 && data.at(-1) === -37.5, 'Re-enabled lanes carry the current signal');
      report.sampling.push({ rate, native, ...counts, maxStep, slope, bound });
      root.unmount(); await until(() => div.childNodes.length === 0, 'lane unmounted'); probe.disconnect(); div.remove();
    }
    // Exercise the actual graph, isolating one voice in the audio mixer.
    const activeKey = `oscillator${voiceIndex}`;
    const ctx = new AudioContext({ sampleRate: rate }); assert(ctx.sampleRate === rate, 'Actual context sample rate matches request'); await ctx.resume();
    const mute = ctx.createGain(), mixer = ctx.createGain(), meter = ctx.createAnalyser();
    mute.gain.value = 0; meter.fftSize = 4096; mixer.connect(meter); meter.connect(mute); mute.connect(ctx.destination);
    // Mirror the actual detune input edges into a DC probe. Its waveform is
    // the effective control value, even though AudioParam.value is intrinsic.
    // This extra source/analyser is test instrumentation, excluded from the
    // separate proposed-topology fixture's allocation counts.
    const edges = new Map(), nativeConnect = new Map(), voiceNodes = [], controlNodes = []; let detuneParam, probe;
    let creates = 0, connects = 0, disconnects = 0, starts = 0, stops = 0;
    for (const method of ['createGain', 'createConstantSource', 'createOscillator']) {
      const create = ctx[method].bind(ctx);
      ctx[method] = () => {
        const value = create(), connect = value.connect.bind(value), disconnect = value.disconnect.bind(value);
        creates++; edges.set(value, new Set()); nativeConnect.set(value, connect);
        if (method !== 'createGain') {
          (method === 'createOscillator' ? voiceNodes : controlNodes).push(value);
          const start = value.start.bind(value), stop = value.stop.bind(value);
          value.start = (...args) => { start(...args); starts++; };
          value.stop = (...args) => { stop(...args); stops++; };
        }
        value.connect = target => {
          const result = connect(target); connects++; edges.get(value).add(target);
          if (probe && target === detuneParam) connect(probe.offset);
          return result;
        };
        value.disconnect = target => {
          disconnects++;
          if (target === undefined) { disconnect(); edges.get(value).clear(); }
          else { disconnect(target); edges.get(value).delete(target); if (probe && target === detuneParam) disconnect(probe.offset); }
        };
        return value;
      };
    }
    const previous = useSynthStore.getState();
    useSynthStore.setState({ masterTune: 0, pitchWheel: 50, oscillatorModulationOn: true, modWheel: 100,
      glideOn: false, ...Object.fromEntries([1,2,3].map(index => [`oscillator${index}`, { ...previous[`oscillator${index}`], waveform: 'triangle', frequency: 0, range: '8', enabled: index === voiceIndex, volume: 5 }])) });
    let h, renders = 0;
    const errors = [], div = document.body.appendChild(document.createElement('div'));
    const root = createRoot(div, { onUncaughtError: error => errors.push(String(error)) });
    function Harness() {
      const manager = useModulationManager(ctx), setSignal = manager.setModSignalFunction;
      React.useEffect(() => setSignal(() => 1), [setSignal]);
      const config = key => ({ oscillatorKey: key, detuneCents: 0, volumeBoost: 1, oscillatorModulation: manager,
        createOscillator: (config, output) => createBaseOscillator(config, () => { throw Error('Standard waveform only'); }, output) });
      const a = useOscillatorFactory(ctx, mixer, config('oscillator1'));
      const b = useOscillatorFactory(ctx, mixer, config('oscillator2'));
      const c = useOscillatorFactory(ctx, mixer, config('oscillator3'));
      const voice = [a,b,c][voiceIndex - 1];
      React.useEffect(() => { h = voice; renders++; }); return null;
    }
    root.render(React.createElement(Harness)); await until(() => { if (errors.length) throw Error(errors.join('\n')); return h?.getNode(); }, 'voice ready');
    assert(voiceNodes.length === 3 && controlNodes.length === 3, 'Actual graph has three voices and three modulation controls');
    h.triggerAttack('A4'); const node = h.getNode();
    const patch = async values => { const before = renders; useSynthStore.setState(values); await until(() => renders > before, 'React patch'); };
    const audioWait = async seconds => { const at = ctx.currentTime + seconds; await until(() => ctx.currentTime >= at, 'audio clock'); };
    const settle = () => audioWait(meter.fftSize / rate + .016 * 2 + ctx.baseLatency + 128 / rate);
    const tone = () => {
      const data = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(data);
      const crossings = [];
      for (let frame = 1; frame < data.length; frame++) if (data[frame - 1] <= 0 && data[frame] > 0) crossings.push(frame - 1 - data[frame - 1] / (data[frame] - data[frame - 1]));
      assert(crossings.length > 3, 'A live audible-path tone is required');
      const span = crossings.at(-1) - crossings[0];
      return { hz: (crossings.length - 1) * rate / span, centsBound: 1200 * Math.log2(1 + 2 / (span - 2)) };
    };
    // Modulation ticks are main-thread timers and can start late on a busy
    // machine. Wait for the expected tone, bounded, instead of a fixed delay.
    const modulatedTone = async (cents, label) => {
      let value;
      await until(() => { value = tone(); return Math.abs(1200 * Math.log2(value.hz / 220) - cents) <= value.centsBound; }, label);
      return value;
    };
    await settle(); const atRest = await modulatedTone(150, 'nonzero rendered modulation before edits');
    detuneParam = node.detune;
    probe = ctx.createConstantSource(); probe.offset.value = detuneParam.value;
    const controlMeter = ctx.createAnalyser(); controlMeter.fftSize = 32768;
    probe.connect(controlMeter); controlMeter.connect(mute); probe.start();
    for (const [source, targets] of edges) if (targets.has(detuneParam)) nativeConnect.get(source)(probe.offset);
    const writes = [];
    for (const method of ['setValueAtTime', 'linearRampToValueAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) {
      if (!detuneParam[method]) continue;
      const original = detuneParam[method].bind(detuneParam);
      detuneParam[method] = (...args) => { const result = original(...args); probe.offset[method](...args); writes.push({ method, args }); return result; };
    }
    await audioWait(256 / rate + ctx.baseLatency);
    const controlSamples = () => { const data = new Float32Array(controlMeter.fftSize); controlMeter.getFloatTimeDomainData(data); return data; };
    const controlValue = () => { return controlSamples().at(-1); };
    assert(controlValue() === 150, 'Effective probe includes intrinsic and connected contributions');
    // Read every rendered sample across the gesture. Polling can step over a
    // dropout of a few milliseconds; a contiguous window cannot.
    const editStart = ctx.currentTime;
    for (const depth of [90, 80, 70, 60]) { await patch({ modWheel: depth }); await wait(8); }
    await settle();
    const observedFrames = Math.ceil((ctx.currentTime - editStart) * rate);
    assert(observedFrames <= controlMeter.fftSize, 'Control window must cover the whole gesture');
    const observed = controlSamples().slice(-observedFrames);
    // Every requested depth is at least 54 cents, smoothed or not, so anything
    // lower is a dropout. The margin is the Float32 rounding bound at 150.
    const floor = 54 - 8 * 2 ** -23 * 150;
    const droppedFrames = observed.filter(value => value < floor).length;
    const after = await modulatedTone(54, 'nonzero rendered final modulation depth');
    report.legacy.push({ voiceIndex, finding: 3, rate, atRest, after, writes, observedFrames,
      droppedMilliseconds: droppedFrames / rate * 1000, minimumCents: Math.min(...observed),
      reproduced: droppedFrames > 0, note: 'Actual hook audio and effective control probe; getters are not assumed to include connected signals.' });
    await patch({ oscillatorModulationOn: false });
    for (const control of ['master', 'oscillator']) {
      await patch({ masterTune: 0, pitchWheel: 50, [activeKey]: { ...useSynthStore.getState()[activeKey], frequency: 0 } });
      h.triggerAttack('A4'); await settle();
      const first = tone();
      await patch(control === 'master' ? { masterTune: 1 } : { [activeKey]: { ...useSynthStore.getState()[activeKey], frequency: 1 } });
      await settle(); const afterKnob = tone();
      await patch({ pitchWheel: 51 }); await settle();
      const afterWheel = tone();
      h.triggerAttack('B4'); await settle();
      const nextNote = tone(); // Whole tone + knob semitone + four-cent wheel step, each once.
      const nextNoteCents = 1200 * Math.log2(nextNote.hz / first.hz);
      report.legacy.push({ voiceIndex, finding: 9, control, rate, first, afterKnob, afterWheel, nextNote, nextNoteCents,
        reproduced: Math.abs(nextNoteCents - 304) > nextNote.centsBound + first.centsBound || Math.abs(1200 * Math.log2(afterKnob.hz / first.hz) - 100) > afterKnob.centsBound + first.centsBound || Math.abs(1200 * Math.log2(afterWheel.hz / afterKnob.hz) - 4) > afterWheel.centsBound + afterKnob.centsBound,
        deferredJumpCents: 1200 * Math.log2(afterWheel.hz / afterKnob.hz) });
    }
    // Zero crossings over a window give its mean frequency, which for a linear
    // glide is the pitch at the window's midpoint.
    const glideSeconds = calculateGlideTime(8.5);
    const clockSlack = 2 * ctx.baseLatency + 2 * 128 / rate;
    for (const control of ['master', 'oscillator']) for (const semitones of [-1, 1]) {
      await patch({ glideOn: false, masterTune: 0, pitchWheel: 50, [activeKey]: { ...useSynthStore.getState()[activeKey], frequency: 0 } });
      h.triggerAttack('A4'); await settle();
      await patch({ glideOn: true, glideTime: 8.5 });
      const start = ctx.currentTime, deadline = start + glideSeconds;
      h.triggerAttack('A5');
      const compare = factor => {
        const measured = tone(), midpoint = ctx.currentTime - meter.fftSize / 2 / rate;
        const progress = Math.min(1, (midpoint - start) / glideSeconds);
        const errorCents = 1200 * Math.log2(measured.hz / (220 * (1 + progress) * factor));
        const slope = midpoint < deadline ? 1200 * Math.log2(1 + clockSlack / glideSeconds / (1 + progress)) : 0;
        return { hz: measured.hz, progress, errorCents, bound: measured.centsBound + slope };
      };
      await audioWait(.3);
      const beforeEdit = compare(1);
      assert(Math.abs(beforeEdit.errorCents) <= beforeEdit.bound, `Glide must be under way before the edit: ${JSON.stringify(beforeEdit)}`);
      await patch(control === 'master' ? { masterTune: semitones } : { [activeKey]: { ...useSynthStore.getState()[activeKey], frequency: semitones } });
      await settle(); const during = compare(2 ** (semitones / 12));
      assert(during.progress < 1, 'The live edit must be measured before the glide deadline');
      await audioWait(deadline - ctx.currentTime + meter.fftSize / rate + clockSlack);
      const afterDeadline = compare(2 ** (semitones / 12));
      report.legacy.push({ voiceIndex, finding: '9 glide', control, semitones, rate, beforeEdit, during, afterDeadline,
        reproduced: [during, afterDeadline].some(value => Math.abs(value.errorCents) > value.bound) });
    }
    const topology = { creates, connects, disconnects, starts, stops };
    for (let edit = 0; edit < 100; edit++) {
      h.triggerAttack(edit % 2 ? 'A4' : 'B4');
      await patch({ pitchWheel: edit % 2 ? 25 : 75, modWheel: 60 + edit % 40 });
    }
    assert(JSON.stringify(topology) === JSON.stringify({ creates, connects, disconnects, starts, stops }), 'Actual control edits preserve all source/gain/connection counts');
    const limitChecks = [];
    meter.fftSize = 16384;
    await patch({ glideOn: false, masterTune: 12, pitchWheel: 100, oscillatorModulationOn: true, modWheel: 100,
      [activeKey]: { ...useSynthStore.getState()[activeKey], frequency: 0, range: '2' } });
    h.triggerAttack('G9'); await settle();
    const highTone = tone(), ceiling = Math.min(22050 * 4, rate / 2 / 2 ** (351 / 1200)), highExpected = ceiling * 2 ** (350 / 1200);
    assert(Math.abs(1200 * Math.log2(highTone.hz / highExpected)) <= highTone.centsBound, 'Rendered combined pitch near reserved Nyquist ceiling');
    assert(node.frequency.value * 2 ** (controlValue() / 1200) < rate / 2, 'Native effective parameters stay below Nyquist');
    limitChecks.push({ kind: 'ceiling', ...highTone, expected: highExpected });
    await patch({ masterTune: 0, pitchWheel: 0, oscillatorModulationOn: false,
      [activeKey]: { ...useSynthStore.getState()[activeKey], range: '4' } });
    h.triggerAttack('C0'); await settle();
    const lowTone = tone(), lowExpected = 40 * 2 ** (-200 / 1200);
    assert(Math.abs(1200 * Math.log2(lowTone.hz / lowExpected)) <= lowTone.centsBound, 'Rendered independent bend after base floor');
    limitChecks.push({ kind: 'floor', ...lowTone, expected: lowExpected });
    report.legacy.push({ voiceIndex, finding: 'limits', rate, limitChecks, reproduced: false });
    root.unmount();
    assert(voiceNodes.every(node => edges.get(node).size === 0) && controlNodes.slice(0,3).every(node => edges.get(node).size === 0), 'Actual voice and control edges retired');
    assert(starts - stops === 1, 'Only the test probe remains started after graph teardown');
    probe.stop(); assert(starts === stops, 'All actual graph and probe sources stopped');
    report.topology.push({ scope: 'actual hooks', voiceIndex, rate, voices: voiceNodes.length, controls: controlNodes.length - 1, steadyCounts: topology, finalCounts: { creates, connects, disconnects, starts, stops } });
    probe.disconnect(); controlMeter.disconnect(); mixer.disconnect(); meter.disconnect(); mute.disconnect(); await ctx.close(); div.remove();
  }
  return report;
};
try {
  const response = await send('Runtime.evaluate', { expression: `(${browserRun.toString()})(${Number(process.argv.find(arg => arg.startsWith("--voice="))?.split("=")[1] ?? 1)})`, awaitPromise: true, returnByValue: true });
  fs.writeFileSync(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? '/tmp/pitch-controls-characterization.json', JSON.stringify(response, null, 2));
  console.log(JSON.stringify(response, null, 2));
  if (response.exceptionDetails) process.exitCode = 1;
  if (process.argv.includes('--verify') && !response.exceptionDetails && response.result.value.legacy.some(check => check.reproduced)) {
    console.error('Strict verification: current production pitch defects remain'); process.exitCode = 1;
  }
  await send('Page.navigate', { url: 'about:blank' });
} finally { clearTimeout(watchdog); ws.close(); }
