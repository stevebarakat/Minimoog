# Delay-buffer safety implementation

Baseline main `6687c31` (merged PR #36), following explicit approval of the [delay proposal](delay-buffer-proposal.md). Merged in independently approved PR #37 (`d940cf9`). [Subsequent independent review and test-only follow-ups](settings-validation-proposal.md#phase-6-closure-and-pr-37-review). Retains the permitted PR #36 tests/documentation follow-ups from that proposal branch.

## Production change and compatibility

The processor allocates `Math.ceil(sampleRate * 2)` floats once per instance. Read positioning uses canonical non-negative wrapping; taps still use `Math.floor(delayTime * sampleRate)`. The sample loop is unchanged: read before write, feedback and wet/dry mix, then advance both heads. At the two-second endpoint the coincident read/write slot contains the sample from one full ring ago, so the delay is two seconds, not zero.

Narrow delay-time validation accepts finite values in [.001,2]. Invalid/out-of-range values retain the last valid tap **without repositioning the read head**, clearing the ring or suppressing samples. The existing flat constructor option receives the same validation with .1 as the initial valid default. This does not fix nested `processorOptions`, change other constructor defaults, clamp invalid times or redesign other parameters.

No new node, timer, state machine, interpolation, crossfade or scheduling path. Feedback/wet/dry controls, branch input gain, immediate tap edits, internal bypass, application mix-disable and retained tails keep their existing semantics. Read-only/native diagnostics are test instrumentation, not production hooks. Filter C/WASM, oscillator scheduling, MIDI policy, fallback and presets are unchanged.

Valid 44.1k behavior is sample-identical to the historical processor over **512,000 seeded samples**, including feedback, bypass and live edits among min/intermediate/max taps. Native AudioParams deliver float32 values: e.g. 1.9 s is slightly below decimal 1.9 before floor. Tests use that delivered value; the resulting one-sample decimal-boundary difference existed previously and is not corrected by interpolation or tolerance relaxation.

Long-delay patches at 48/96k intentionally change from non-finite or aliased timing to the supported physical delay. No preset migration. Buffer storage is 352,800/384,000/768,000 bytes at 44.1/48/96k. Existing effect gain laws and potentially discontinuous immediate time edits remain; click/timbre listening is separate.

## Automated regression and rejection

**55 delay cases** join the existing DSP/runtime gate:

- Every rate × five times (.001/.100013/1/1.9/2 s) × feedback 0/.3/.95: exact first/repeated echo frames and amplitudes across four repeats, no premature/extra samples, finite output and in-range integer heads. Full-ring maximum and fractional-time quantization are explicit assertions.
- Warm heads over repeated wraps and immediate long/short edits; rejected NaN/infinities/negative/zero/subminimum/overmaximum values preserve rendered history versus an untouched peer, followed by valid operation.
- Internal bypass passes raw input while freezing heads/storage; muting input with the processor enabled advances the ring and drains/recirculates existing content. Replacement instances start clean.
- Historical 44.1k output equivalence uses quarantined non-public source text from `6687c31`, not a runtime alias or another shipped implementation.

Eight isolated mutations are rejected by meaningful assertions: historical implementation, fixed allocation, signed remainder without normalization, fractional tap, short ring, invalid-value admission, invalid-value clamping, and write before read. No syntax/reference/type errors count. The historical single-add wrap becomes mathematically adequate on supported taps after correct sizing; tests verify behavior, not one required spelling of modulo.

[Retained evidence](delay-buffer-implementation-evidence.json) includes these outcomes and the native measurements. The earlier five resonance-smoothing/clamp tests and their fixed-smoothing/fixed-Hz mutation evidence remain unchanged, along with attributed reviewer response measurements, the open 96k measurement reliability finding and stress-ceiling limitations.

## Native audio and lifecycle

Chrome for Testing 143.0.7499.4, macOS, isolated profiles and muted sinks; system volume unchanged.

**48 native OfflineAudioContext cases** load the production content-versioned worklet at actual 44.1/48/96k. Forty-five combinations mirror the time/feedback matrix; three further renders change the tap at an actual suspended audio boundary before a later impulse. Exact echo frames and four feedback repeat amplitudes pass the existing 2e-7 numerical bound. No non-finite output; no near-zero full-ring echo. The 2-second first echoes occur at 88,200/96,000/192,000 frames.

Separate **production-app** cases at all three rates verify the real VCA → branch input → delay → effects/master route, not only an isolated processor. A real pointer note reaches the delay input. App mix-disable sets the input gain to zero while processor `enabled` remains 1. The pending two-second tail survives explicit UI power-off/resume: audio time freezes during 250 ms wall time, one context/one delay are reused, and the tail appears at the delay output and production master. Measured first wet observations are **2.00853 / 2.00533 / 2.00533 seconds** at 44.1/48/96k, within the declared .12-second realtime analyser/poll window around two seconds; precise sample timing is established separately above. Internal bypass passes a new note immediately. Context closure plus page reload creates a fresh graph with silent delay history. Existing hook tests cover in-place context-generation replacement; the native replacement check is a full reload, not an invented UI replacement control.

Existing native MIDI panic/effects-tail checks also pass **nine scenarios / 48 signal assertions** at the three actual rates; these preserve the scoped panic/handback and shared-tail policies. Manual listening, physical MIDI and other browser engines are not inferred from simulated MIDI or RMS assertions.

## Assets, production and offline upgrades

Only the delay processor's executable bytes change. Content hashing automatically produces the new versioned URL; no handwritten cache/manifest or checksum scheme is introduced. Filter source/WASM/checksums/licensing remain unchanged and reproducible. Historical worklet text is test data outside `public`.

Automated current/legacy worker checks seed old delay bytes under raw and old hashed URLs and verify exact new bytes. Real Chromium upgrades from isolated PR #36 builds exercise both current complete-release and legacy pre-PR #7 workers: failed WASM-download rollback, explicit update acceptance, two fully loaded old windows reloading, previous release retention where applicable, and network-off reopening. Both use the new versioned delay URL, inspect its allocation/validation implementation and render finite non-silent two-second delayed audio through the app's actual delay node offline. Existing filter readiness/non-pass-through checks remain. Upgrade AudioContext rate is 48k; exact delay correctness at all three rates is established by the separate native matrix and lifecycle runs.

Setup corrections retained in the record: the first short-delay unit fixture inspected legitimate fifth/later repeats beyond its intended four-repeat window, and the first bypass fixture expected an unused zero slot to change. The first native matrix expected decimal-double 1.9 rather than the float32 AudioParam value. Correcting the fixtures did not alter production behavior or widen tolerances.

## Gate, limits and reproduction

Complete gate: **1,057 application tests / 67 files**, **167 DSP/runtime checks** (112 filter/runtime including PR #36 follow-ups + 55 delay), **ten audio/offline checks**, lint/CSS/app/test types, production build, filter distribution/licensing and byte-identical pinned Emscripten rebuild. No static filter baseline regenerated. Phase 6 is not globally closed.

Run `npm run lint`, `npm run lint:css:check`, `npm run typecheck:tests`, `npm run test:run`, `npm run check:filters`, `npm run test:filters`, `npm run build`, `node scripts/check-filter-distribution.mjs`, `npm run check:audio-assets`. Mutation reproduction: `node scripts/delay-mutations.mjs /tmp/delay-mutations.json`.

With the built app preview in `VOICE_APP_URL` and an isolated autoplay-enabled Chromium endpoint in `VOICE_BROWSER_URL`, run `scripts/delay-browser.check.mjs`, `scripts/delay-app.check.mjs` and `scripts/midi-readiness.check.mjs <output.json> --panic`. Each selects all three rates. For real upgrades, archive/build PR #36 in an isolated directory, run `python3 scripts/filter-upgrade-server.py /absolute/old-checkout 5202`, and use a separate browser with `UPGRADE_PORTS=5202,5203 node scripts/filter-upgrade-browser.check.mjs <output.json> --delay`. Restart the fixture server between complete runs.

No recovery policy for unrelated invalid feedback/input samples is added; the approved guard addresses delay time only. The constructor-options mismatch, native fallback limitations, time-change click quality, manual preset/LO listening, physical MIDI, Firefox/Safari, hardware calibration and all previously deferred work remain open. The documented filter native measurement intermittence and loose stress bounds remain unresolved, not hidden by this delay correction.
