# Persistent voice oscillators

Implemented on `refactor/persistent-oscillators`, awaiting review. Baseline: main `b3422dc`, including PR #14 and its review fixes. No remaining Phase 5 work or Phase 6 DSP work is included.

## Ownership and behavior

`useAudioContext` owns context initialization/closure. The existing power button suspends/resumes the same context and graph. `useCoreAudioNodes` owns the mixer/master/VCA; the VCA starts closed. Each `useOscillatorFactory` owns one native oscillator and one unpooled voice gain for a specific context/mixer graph. Its setup effect creates, connects and starts that source; its cleanup stops and disconnects it and its gain. Initialization failure also cleans up the partially initialized voice. Native sources are never restarted after disposal.

There are exactly three live voice oscillators per initialized graph. StrictMode's setup/cleanup/setup replay may create six sources cumulatively, but retires the first three before starting the replacement generation. Patch edits, notes and power cycling do not rebuild the graph. Context replacement retires the old graph, and stale voice/envelope callbacks cannot act on its replacement. The shared pool now requires context identity when reusing nodes; this narrow guard is needed to keep replacement graphs from receiving foreign-context nodes.

Note events change frequency and envelope automation, never voice connections or source lifetimes. Both release modes reach exact VCA zero. No release callback can stop a newer note. Modulation attaches by voice lifetime and modulation-control changes, rather than per attack; its existing signal calculation, interval and pitch-bend composition remain unchanged. OSC3 runs internally but its keyboard-off mixer gain remains muted: this does not implement the deferred drone behavior.

A source-specific ordered gate in `useEnvelopes` combines pointer, QWERTY and MIDI notes. Last-pressed ownership wins; releasing an inactive owner cannot release the active note. Same-pitch notes from different sources retain independent ownership. Keyboard blur/visibility/Escape/unmount cleanup releases keyboard/pointer owners without ending MIDI ownership. MIDI NOTE_OFF and velocity-zero NOTE_ON use the same immediate handback. Device/channel-specific ownership, panic/disconnect handling and physical QWERTY mapping changes are not included.

Attacks and handbacks still retrigger the existing envelopes, including when glide is enabled; no new single-trigger mode is introduced. Keyboard/MIDI dispatch delays and the artificial minimum gate are removed. Consequently a press/release at the very same audio timestamp can have no rendered energy; it still issues attack and release in order. Existing audio-timeline pitch smoothing remains, and the 200 ms filter-envelope delay is untouched.

## Interrupted automation

`LinearAutomation` owns the intrinsic linear schedule for each voice frequency and the VCA. It computes the effective value at an interruption and uses native `cancelAndHoldAtTime` when available. The compatibility fallback cancels future values and reinstates the interrupted ramp endpoint at the hold time before setting the held value. It does not cancel a ramp and then read an already-altered value. Its small schedule is replaced on each hold, rather than growing with every note.

Retriggers now ramp from the effective level instead of snapping it to 30% of that level. This is an intentional removal of a discontinuity required by the continuity safeguard, while preserving attack/decay times, sustain and release mappings. The helper supports only the set/linear automation it owns, not arbitrary externally written targets, curves or modulation sums. See [MDN's cancel-and-hold reference](https://developer.mozilla.org/en-US/docs/Web/API/AudioParam/cancelAndHoldAtTime) and the [Web Audio specification](https://webaudio.github.io/web-audio-api/#dom-audioparam-cancelandholdattime).

## Regression assertions

All six PR #14 expected failures are ordinary passing tests: early stops with decay on/off; stale release stopping a retrigger; growing oscillator allocations; growing gain allocations; and retained mixer-input connections. Their behavioral assertions remain intact.

Necessary assertion updates:

- Recorded `cancel` events become `hold` events for native cancel-and-hold. Effective levels and mapped deadlines remain asserted exactly.
- The loudness unit hook no longer accepts sources, so its disconnected oscillator spy is removed. Both suspended-release source-lifetime assertions now run against the real voice graph with decay on/off; the unit tests still require immediate VCA zero and cancelled automation.
- All 22 short-press scenarios remain. Six timer-dependent event expectations change: a completed short press releases before the next attack; a slide attacks immediately then releases on blur; handbacks visit each still-held note immediately; and focus loss follows an already-issued attack with a release. Exact traces and final key states remain asserted, with additional immediate attack/release checks.
- The old `useAudio` smoke test mocked obsolete oscillator hooks. It now mocks the actual oscillator factory; its empty context is an orchestration stub, not a native graph test.
- The rapid-sequence test's final wait is tightened to the release deadline alone; the removed 5/15 ms gates are not added as test slack.

Additional tests cover unchanged graph events across 100 notes, single start/stop per native source, StrictMode, suspension/resumption, context replacement, stale callbacks, modulation registration/cleanup, same-pitch pointer/QWERTY ownership, cross-source MIDI handbacks, velocity-zero note-off, keyboard cleanup while MIDI remains held, OSC3 keyboard-off muting, readiness after an early release, and interrupted gain/frequency automation with native and fallback holding.

The fake records topology and linear control schedules. It does not render samples, model browser render quanta, phase/waveform output, scheduled native source lifetimes, DSP, hardware or memory/GC behavior. Its native single-use start enforcement is retained.

## Verification on 2026-12-25

Baseline quality gate passed with 460 tests (six expected failures). Final local quality gate: 482 tests across 55 files, with no expected failures; ESLint, Stylelint, app/test type checks, full Vitest suite, byte-for-byte filter rebuild, 37 filter runtime checks, production build, published source/notices validation and six production audio/offline checks. Configuration type checking remains the separate deferred Phase 9 item.

### Native Chromium measurements

Chromium 143.0.7499.4, headless on macOS. Hardware output was muted through a zero-gain sink. These are metered native browser checks, **not listening tests**.

`voice-browser.check.mjs` exercises the actual oscillator factory/base oscillator/envelope hooks in a React StrictMode harness, with a direct mixer/VCA/analyser chain rather than the full filter/effects graph:

| Requested and actual rate | A4 handback at current 8-foot mapping | Output after release | Live sources after teardown | Allocation/start/connection changes over 100 notes |
| --- | --- | --- | --- | --- |
| 44,100 Hz | 220 Hz | RMS 0 | 0 | 0 |
| 48,000 Hz | 220 Hz | RMS 0 | 0 | 0 |
| 96,000 Hz | 220 Hz | RMS 0 | 0 | 0 |

At each rate, held output and intermediate release output were nonzero; retriggered output remained nonzero past the old release deadline; a gate released during suspension remained zero after resume. StrictMode produced six cumulative source creations/starts and three stops during replay, with three live sources during note testing; unmount stopped the remaining three and disconnected every voice edge.

Six native OfflineAudioContext renders separately checked interrupted linear automation with native hold and the compatibility fallback at these same rates. Samples before/at/after the hold matched the expected continuous ramp to Float32 precision; the endpoint and subsequent samples were zero. Expected values use actual sample indices, accounting for fractional timestamps at 44.1 kHz.

`voice-app.check.mjs` additionally exercised the full app at its actual 48 kHz rate: noise enabled while idle yielded RMS 0; a pointer note through the filter/output graph yielded nonzero signal; pointer/QWERTY releases and 100 rapid pointer presses ended at RMS 0. Power off suspended and power on resumed one context, with the same three sources, three starts and zero stops. No page errors were observed. Delay/reverb were disabled and filter modulation was off for this smoke check.

To reproduce, run Vite on port 5173 and launch an isolated Chromium profile with `--headless --remote-debugging-port=9224 --autoplay-policy=no-user-gesture-required`. The scripts use Node's built-in WebSocket client, with no browser package dependency:

```sh
node scripts/voice-browser.check.mjs /tmp/voice-native-results.json
node scripts/voice-app.check.mjs /tmp/voice-app-results.json
```

`VOICE_BROWSER_URL` and `VOICE_APP_URL` override the default local endpoints. Use an isolated test browser/profile: these checks navigate its page and set the local test patch. Both checks leave it at about:blank afterward. The voice harness uses an audio-clock deadline, including two render quanta for observation, rather than assuming wall-clock waits equal audio progression.

### Still required

- Firefox and Safari native behavior, including the fallback on an actual browser lacking native hold.
- Listening for clicks, phase/timbre changes and envelope feel on real hardware.
- Physical MIDI overlap and cross-input testing, microphone input and permission handling.
- Full filter/effects behavior at 44.1/96 kHz and other sample rates; no Phase 6 DSP correctness claim is made.
- Browser/OS interruption, hardware sample-rate changes, and long-running heap/GC/audio-thread memory profiling.

Recorded source/gain/connection counters establish graph stability only. They do not establish stable browser memory or absence of audible artifacts.
