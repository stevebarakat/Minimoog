# Minimoog release checklist

Repository release plan for Codrops Discover. Reconciled on 2026-12-25 against `main` at `2fe0801` and the maintainer's reported phase 3 browser verification.

## Current status

| Work | Status | Evidence |
| --- | --- | --- |
| Quick wins | Complete | [PR #4](https://github.com/stevebarakat/Minimoog/pull/4), merge `4346eaf` |
| Phase 1 · Guardrails | Merged; configuration type checking remains deferred | [PR #5](https://github.com/stevebarakat/Minimoog/pull/5), merge `97307e5` |
| Phase 2 · Microphone | Complete | [PR #6](https://github.com/stevebarakat/Minimoog/pull/6), merge `b6cfea4` |
| Phase 3 · Versioned audio and offline updates | Complete | [PR #7](https://github.com/stevebarakat/Minimoog/pull/7), merge `2fe0801` |
| Phase 4 · Graph readiness | Complete, awaiting merge ([PR #8](https://github.com/stevebarakat/Minimoog/pull/8)); some checks carried forward to later phases and release testing | Branch `fix/audio-graph-readiness`; [verification guide](audio-graph-readiness.md) |
| Phases 5–9 and release testing | Outstanding in this plan | Carry forward the original audit; revalidate each finding before implementation |

Keep this file aligned with implementation: mark tasks complete with a commit or PR and record automated and manual verification separately. The numbers, letter codes and line references below come from the original audit; line numbers may have moved. Unchecked findings in later phases are retained planning items, not a claim that every one was re-audited during this reconciliation.

The maintainer completed the phase 3 browser checklist in [Offline use and updates](offline-updates.md). This does not mark the broader release-testing matrix below complete. Browser versions and individual manual run logs were not recorded.

## Quick wins

_Merged to main (PR #4). Each fix has a regression test that fails without it._

- [x] **Destructure showToast everywhere** (#12, Medium) — useToast() returns { showToast, closeToast }, but four callers invoke the object itself, so error feedback throws a second error. Test the failing paths (clipboard denied, storage error). Files: `useCopyUrl.ts`, `usePresetsDropdown.ts`, `CategoryFilter.tsx`, `SavePreset.tsx`
- [x] **Use ?? for effectsVolume in preset export** (#21, Low) — `state.effectsVolume || 7` turns 0 into 7. Files: `src/utils/presetConversionUtils.ts:175`
- [x] **Fix service-worker precache path** (#11, Low) — `/audio/impulse-response/` should be `/audio/impulse-responses/`. addAll is all-or-nothing, so nothing in AUDIO_FILES is precached today. Files: `public/sw.js:22`

## Phase 1 · Guardrails

_Merged to main (PR #5): commits 2a3d53d (g1–g6) and 029f85a (g4b). CI now gates lint, Stylelint, app and test type checks, Vitest, filter validation and the build. Configuration type checking remains deferred to the single-CSP work in Phase 9; its task below is still open._

- [x] **Delete the dead LFO and vibrato path (don't add the missing import)** (C, High) — useModulation.ts calls getPooledNode and releaseNode without importing them. The ReferenceError is swallowed, so the LFO node is never created and useVibratoEffect never runs. Adding the import would start a second vibrato writer on detune, alongside the modulation manager. Files: `useModulation.ts`, `useOscillatorModulation.ts`, `useVibratoEffect.ts`
- [x] **Delete demo components and stale code** (#25, Low) — Demo components, backup files and the stale filter-type union all produce type errors and maintenance noise. Files: `AudioBufferOptimizationDemo`, `AudioWorkletOptimizationDemo`, `AudioParamOptimizationDemo`, `FilterTypeList.tsx`
- [x] **Fix ESLint errors and warning** (#13, Medium) — Unused useRef, unused logger, @ts-ignore → @ts-expect-error, and the missing glideOnRef dependency. Files: `ControlsContainer.tsx`, `usePerformanceMonitoring.ts`, `touchDetection.ts`, `useMidiMessageHandler.ts`
- [x] **Make the app type check pass** (#13, High) — `tsc -p tsconfig.app.json --noEmit` reports 160 errors on main (155 after the quick wins). Fix application code first; tests can follow. Real bugs among them: getFilter called with 3 args, comparisons against a 'square' waveform that doesn't exist in the type, and the MIDI 'unsupported' state. Files: `useFilterNode.ts`, `useOscillator3Control.ts`, `useModulationSources.ts`, `useMidiDeviceSetup.ts`
- [x] **Fix the Mixer keyboard-navigation test and act() warnings** (#13, Medium) — Focus moves from the knob into a touch popover. About 49 act() warnings come from Knob2. Files: `Mixer.integration.test.tsx`, `Tooltip.tsx`
- [x] **Gate CI on tsc, lint, Vitest, filter checks and build** (#13, High) — The build script and the workflow skip the type check, lint and UI tests. Files: `package.json`, `.github/workflows`
- [x] **Fix type errors in test files, then gate them in CI** (#13, Medium) — Done: 72 errors fixed and npm run typecheck:tests runs in CI. Mocks now use the shared typed store and AudioContext mocks; no any, ts-ignore or new casts (12 old casts removed). Files: `src/**/__tests__`, `src/test`
- [ ] **Type-check the Vite and security config** (#22, Low) — Rechecked on 2026-12-25: `tsc -p tsconfig.node.json --noEmit` reports 11 errors across `security.config.ts`, `vite-security-plugin.ts` and `vite.config.ts`. This configuration check is separate from the passing application/test checks and is not gated in CI. Fix and gate it as part of the single-CSP work in Phase 9 (x3). Files: `tsconfig.node.json`, `security.config.ts`, `vite-security-plugin.ts`, `vite.config.ts`

## Phase 2 · Microphone

_Merged to main as PR #6 on 2026-12-20. Three separate commits: 98413f9 microphone lifecycle (l1, l1t), 91461ea rocker-switch clicks (l1s), 38bcd5b closed VCA at rest (n1). Each commit passes lint, type checks and tests on its own; the full gate passes on the branch (351 tests). Manual browser verification is complete. Approved: External Input stays routed through the VCA, and Noise and External Input follow the full loudness envelope, including release. Graph readiness (r1) stays in Phase 4._

- [x] **Stop microphone tracks** (#10, High) — Done. Tracks stop on switch-off, power-off and unmount; late getUserMedia results are stopped; one capture per session; volume no longer rebuilds the graph or re-requests the mic. Errors show a toast and switch the input off. Also fixed: input on at page load never captured, and volume changes silenced the mic. Files: `useExternalInput.ts`
- [x] **Test mic teardown** (#10, High) — Done: 14 hook lifecycle tests plus 1 component test (toast + switch off), using a typed fake MediaStream. 11 of the 14 fail on the original logic. Files: `useExternalInput.test.ts`
- [x] **Stop rocker switches dropping clicks during re-renders** (New, High) — Found in manual testing: External Input could only be switched off at volume 0. Pre-existing since the first commit. RockerSwitch declared its inner components inside render, so every re-render remounted the switch; the overload meter re-renders on every level change while the mic is live, so the press and release landed on different elements and no click fired. At volume 0 the meter is silent, so clicks worked. Done: the inner components are now defined at file level, which fixes all 18 rocker-switch users. Two regression tests fail on the old code. Files: `RockerSwitch.tsx`, `RockerSwitch.test.tsx`, `ExternalInput.test.tsx`
- [x] **Close the loudness VCA at rest** (New, High) — Found in manual testing: with Noise on, power-on followed by any UI interaction made noise audible with no note played, until the first note was released. Pre-existing since the first commit. The VCA (loudness envelope gain) started at gain 1, so continuous sources (Noise, External Input) passed straight through until the first release set it to 0. Silence until the first interaction came from r1: the VCA's output chain only connects on a re-render after the async effects setup. Oscillators aren't affected because they start and stop per note. Done: the VCA starts at 0, with a regression test that fails on the old code. Noise and External Input now follow the full loudness envelope, including release, like the oscillators; External Input stays routed through the VCA, as on the hardware (approved). Files: `useCoreAudioNodes.ts`, `useCoreAudioNodes.test.ts`

## Phase 3 · Versioned audio assets and offline updates

_Merged to main as [PR #7](https://github.com/stevebarakat/Minimoog/pull/7), merge `2fe0801`, implementation `7a9f503`. The initial service-worker retirement approach was superseded: offline use is retained, with a complete cache for each release and an explicit update/reload flow. The legacy worker's fixed-name cache-first audio cache could serve stale worklets and WASM indefinitely; content-versioned audio URLs and separate release caches address this._

_Verification: 368 Vitest tests across 50 files, 6 production audio/offline checks, and 35 filter runtime/source/audio checks passed locally. Production build, app/test type checks, ESLint, Stylelint and published filter source/notices validation passed. GitHub CI passed both quality and filter-validation jobs, including the reproducible filter rebuild; the Vercel preview passed. The maintainer reported completing the manual browser checklist before merge. Configuration type checking remains the separate open Phase 1 item._

- [x] **Version worklet and WASM URLs from their content** (#11, High) — A Vite plugin hashes each .js, .wasm and .wav under public/audio, and every loader uses `?v=<first 16 hex of SHA-256>`. Changed assets get new URLs; unchanged assets retain their URLs. The public/ layout, SHA256SUMS and filter distribution check are unchanged. WASM and impulse-response fetches use Subresource Integrity. Failed WASM requests or integrity mismatches fall back to bypass and can retry on the next power-on. The dev server restarts when audio files change. Files: `vite-audio-assets-plugin.ts`, `src/utils/audioAssets.ts`, `filterSingleton.ts`, `useEffectsNodes.ts`, `useNoise.ts`, `useExternalInput.ts`, `useAudioContext.ts`, `nodePoolingUtils.ts`
- [x] **Preserve offline use with complete release caches and controlled updates** (#11, High) — Replaces the abandoned worker-retirement task. The production build injects a manifest of all shipped app files, including versioned audio URLs, into `/sw.js`. Installation checks integrity and rejects incomplete releases without replacing the working one. Each release gets its own cache. The app confirms offline readiness and offers **Update and reload** once an update is waiting. Acceptance reloads controlled windows running the new update flow; closing all windows also allows activation. Activation removes the three legacy Minimoog caches and older release caches, retaining the previous release for transition requests. Other apps' caches are left alone. Development does not register a worker. Keep `/sw.js` at its stable URL. Files: `public/sw.js`, `src/utils/serviceWorker.ts`, `src/components/OfflineStatus.tsx`, `vite-audio-assets-plugin.ts`, `App.tsx`, `README.md`
- [x] **Test versioned loading, offline caching and update activation** (#11, Medium) — Vitest covers versioned URLs, content manifests, raw audio URL detection, integrity options, fetch failures, filter retries, registration, update acceptance and reload behavior. `check:audio-assets`, run after the build in CI, exercises the generated worker: precache integrity and embedded audio versions, failed-install rollback, cache cleanup, offline navigation/audio, explicit activation and untouched external/unlisted requests. Files: `audioAssets.test.ts`, `serviceWorker.test.ts`, `filterSingleton.test.ts`, `scripts/audio-assets.check.mjs`
- [x] **Test an upgrade from a cached previous release** (#11, High) — The saved legacy worker fixture serves stale bytes for an unversioned WASM URL; the versioned URL bypasses that cache. Activation checks verify legacy-cache removal. The maintainer completed the real-browser upgrade, offline and update checks in [Offline use and updates](offline-updates.md). Older app windows without the new reload handler must be closed and reopened during migration. Browser versions and individual run logs were not recorded. Files: `scripts/fixtures/legacy-sw.js`, `scripts/audio-assets.check.mjs`, `docs/offline-updates.md`

## Phase 4 · Graph readiness

_Complete on `fix/audio-graph-readiness`, awaiting merge. Automated verification and the maintainer's detailed browser follow-up are recorded in [Audio graph readiness](audio-graph-readiness.md). Chrome, Firefox and Safari had user-reported normal patch sound and silence after the tail. Chrome power cycling and suspend/resume were observed without reported noise or doubling. A changed-build update/offline pass and a subsequent clean-build update across two windows were observed. An instrumented Chromium recheck then measured the signal: dry sound at 100% reverb mix with the impulse response loading or missing, no late filter attack after an early release, reverb loading while only the delay module is held, Aux gain restoration, and saved-preset persistence all passed. A follow-up also passed for an Aux-off shared link, effect-switch edits while bypassed, interrupted startup, blocked filter files, saved filter settings, and a changed production build with offline reload. It found an older bug, now fixed locally after a first incomplete fix: a key held through power-off kept sounding after power-on. The maintainer confirmed on 2026-12-25 that the stuck-note fixes work in Safari and Firefox; browser versions and individual runs were not recorded. Detailed filter/effect accuracy was not independently verified (Phase 6), and browser/OS interruption is untested (release testing). MIDI permission/support and meta-CSP observations remain recorded for later triage. The earlier phase 3 verification does not replace these checks._

- [x] **Store audio nodes in state, not refs** (#5, High) — Core, initialized filter and effects nodes are published through context-bound React state. Their arrival triggers output wiring and parameter application automatically. The dry path is established while assets load; the loudness VCA starts closed. Output edges are disconnected on cleanup. Files: `useCoreAudioNodes.ts`, `useFilterNode.ts`, `useEffectsNodes.ts`, `useAudioNodeCreation.ts`
- [x] **Wire delay and reverb independently; cancel async setup** (#5, High) — Each branch loads and connects independently. Impulse download/decode failure leaves delay and dry sound working. Cleanup aborts impulse fetching and prevents late module/decode results from creating or connecting nodes. Files: `useEffectsNodes.ts`, `audioAssets.ts`
- [x] **Wait for the worklet's init acknowledgement** (#6, High) — `getFilter` resolves only after `filter-ready`, emitted after WASM initialization. Initialization errors reject safely rather than throwing from the port callback. Initialization has a 15-second timeout that starts once the files have downloaded; disposal/context replacement cancels it. Worklet cleanup prevents late WASM initialization from restoring a disposed processor. Files: `filterSingleton.ts`, `huovilainen-worklet-processor-optimized.js`
- [x] **Re-send cutoff and resonance once the filter is ready** (F, High) — Publishing the acknowledged filter reruns the existing `useFilterParameters` effect with the latest stored settings and keyboard tracking. A regression test changes the cutoff during startup and verifies it is applied after acknowledgement. Cutoff ownership during filter modulation remains Phase 6 work. Files: `useFilterNode.ts`, `useFilterParameters.ts`, `useAudioNodes.test.ts`
- [x] **Handle processorerror, show engine errors, dedupe init** (#6, Medium) — Concurrent filter requests share one promise. Filter initialization/runtime failures and effect failures are surfaced in an accessible alert; the filter falls back to the direct VCA path. Failed initialization can be retried by a subsequent acquisition; the UI directs users to reload. Context disposal closes the worklet port. Files: `filterSingleton.ts`, `useFilterNode.ts`, `useEffectsNodes.ts`, `useAudioNodes.ts`, `useAudio.ts`, `Minimoog.tsx`, `useAudioContext.ts`
- [x] **Test startup with slow and failed asset loads** (#5 #6, Medium) — Graph tests cover independent effect readiness, saved settings, slow/failed loading, download/decode failure, processor errors, StrictMode and stale setup after teardown/context replacement. Singleton tests cover acknowledgement, asset failures, integrity failure, deduplication, retry, disposal and timeout; real worklet tests cover acknowledgement, initialization failure and cleanup. Files: `useAudioNodes.test.ts`, `filterSingleton.test.ts`, `Minimoog.integration.test.tsx`, `scripts/filter-runtime.check.mjs`

The two final-review defects are fixed: reverb readiness now gates dry/wet compensation, preserving audible dry fallback while its impulse response is pending/failed; queued filter attacks are cancelled on release and scoped to their context, with obsolete scheduled attacks cancelled on retrigger/cleanup. Thirteen permanent regression cases were added (11 failed before the fixes); the full suite now passes 442 tests, including the later short-press, power-off and [pull request review](audio-graph-readiness.md#pull-request-review-fixes) cases. Focused rechecks passed at signal level in Chromium, and the maintainer confirmed the dry fallback by listening. See [final code review](audio-graph-readiness.md#final-code-review) and [instrumented recheck](audio-graph-readiness.md#instrumented-chromium-recheck-2026-12-25).

Manual testing also exposed the master Effects/Aux rocker overwriting both effect switches. The local fix gives it an independent persisted flag and gates the wet output without changing delay/reverb settings. The maintainer confirmed the original reproducer, dry/wet behavior for all four effect combinations, an edit while bypassed, a shared-link round-trip and local settings persistence. Gain restoration and saved-preset persistence have since been measured in Chromium; see [Aux Output (Effects)](aux-output.md).

## Phase 5 · Voices and input

_The persistent-oscillator refactor is its own branch and PR, with no other changes in it. Its regression tests land first, against the current code; the other input fixes follow in separate PRs._

- [x] **Write voice regression tests before refactoring** (#3 #4 #16 E, High) — Merged in [PR #14](https://github.com/stevebarakat/Minimoog/pull/14), including native single-use start enforcement and a checked glide handback. The six expected failures are ordinary passing cases on the refactor branch.
- [x] **Keep the three oscillators running continuously** (#3 #4 #16 E, High) — Implemented on `refactor/persistent-oscillators`, awaiting review. Exactly three live voice sources per initialized graph; note events change parameters. Suspend/resume reuses the graph; teardown/replacement stops and disconnects its sources. StrictMode can create a new generation after fully retiring the old one. See [ownership and verification](persistent-oscillators.md).
- [x] **Remove the oscillator stops on release** (#3, High) — Both envelope hooks leave sources running. VCA release reaches exact zero on the AudioContext timeline, without a wall-clock stop callback. Interrupted linear automation holds its effective value using native cancel-and-hold or the tested fallback.
- [x] **Remove the 5/10/15 ms handover delays** (#4, High) — Keyboard/pointer and MIDI attacks and handbacks are synchronous, with shared source-specific note ownership. All 22 short-press scenarios remain; timer-specific exact event traces were updated for immediate attacks. The 200 ms filter-envelope delay remains out of scope.
- [x] **If anything stays per-note, dispose it properly** (E, High) — Voice oscillators and gains are graph-owned, allocated once per graph generation and disconnected on teardown. Voice gains bypass pooling. Counts and topology stay flat over 100 notes. A pool context-identity guard prevents graph replacement from acquiring foreign-context nodes.
- [x] **Release QWERTY notes by physical key (separate PR)** (#9, High) — Implemented on `fix/qwerty-key-ownership`, awaiting review. The existing code-to-note map now rejects duplicate physical presses, retains a shared pitch until its last physical key ends, and is cleared by QWERTY-only blur/Escape cleanup. Captured keyup/Escape releases work after focus changes without releasing pointer/MIDI owners. See [behavior and verification](qwerty-key-ownership.md). Files: `Keyboard.tsx`
- [ ] **Remove the 200 ms filter-envelope delay** (#4, Medium) — Applies when filter modulation is on. Phase 4 now cancels obsolete scheduled attacks, but the 200 ms delay remains and should be removed in the voice/input work. Files: `useFilterEnvelope.ts`
- [ ] **Fix footage range multipliers (separate PR)** (#7, High) — 16′ and 8′ both map to 0.5, so 16′→8′ does nothing and 8′→4′ jumps two octaves. Choose the reference pitch, then test that each step from 32′ to 2′ is ×2. Files: `baseOscillator.ts:23`
- [x] **Combine pitch bend and modulation in one place** (#7 #24, High) — Implemented on `refactor/pitch-modulation-composition`, pending independent PR review. `VoiceFrequency` owns note/glide/live tuning, intrinsic detune owns ±200-cent bend, and three graph-owned ConstantSource/Gain lanes add modulation. Approved 3 ms depth ramps and independent sample-rate/footage-aware frequency bounds resolve audit #2/#3/#9. The 24 targeted regressions are ordinary passes; six unrelated expected failures remain. Complete gate: 711 tests / 62 files. Native Chromium at actual 44.1/48/96 kHz and limitations are recorded in [the implementation report](persistent-voice-audit.md#pitch-composition-implementation-after-pr-21). Files: `voiceFrequency.ts`, `frequencyUtils.ts`, `useOscillatorFactory.ts`, `useModulationManager.ts`, `baseOscillator.ts`
- [ ] **Make oscillator 3 free-running when its keyboard control is off** (New, Medium) — Oscillator 3 is never started when keyboard control is off, so it only exists as a modulation source and never sounds through the mixer as a drone. The old free-running hook was never wired in and has been deleted. Files: `useEnvelopes.ts`, `useOscillatorFactory.ts`
- [ ] **Handle MIDI panic and disconnects** (#14, Medium) — Handle All Notes Off (CC 123) and All Sound Off (CC 120). Release held notes when a device disconnects. Files: `useMidiMessageHandler.ts`, `useMidiDeviceSetup.ts`

## Phase 6 · DSP

_Can run in parallel with Phase 4. At 44.1 kHz only the envelope part of the audio baseline should change._

- [ ] **Give the filter envelope a real release** (#1 A, High) — setEnvelopeRelease sets phase 0, so release does nothing. Because envelopeActive stays on, the cutoff knob and keyboard tracking stop working after the first note. Add a release phase that clears envelopeActive when it finishes. Test: after a note ends, the cutoff knob changes the output. Files: `huovilainenFilterKernel.c:153`
- [ ] **Fix the attack-to-decay transition** (#1, Medium) — At the switch, progress stays at 1, so the filter jumps to the sustain level for one update. Files: `huovilainenFilterKernel.c updateEnvelope()`
- [ ] **Give cutoff one owner while filter modulation is on** (B, High) — The worklet ignores forModulation, so the delayed attack restarts the WASM envelope, and from then on the modulation cutOff messages are ignored. useFilterModulation's port listener never fires (port messages only go to the worklet), so its envelope-blending code is dead. Files: `useFilterModulation.ts`, `useFilterEnvelope.ts`, `worklet handleLegacyMessage`
- [ ] **Use the real sample rate in the filter** (#2, High) — Export setSampleRate() from WASM and use the worklet's sampleRate for coefficients and the envelope clock (frameCount / 44100 today). Files: `huovilainenFilterKernel.c:83`, `huovilainen-worklet-processor-optimized.js`
- [ ] **Size the delay buffer from sampleRate and wrap indices safely** (#2 D, High) — The buffer is 44,100 × 2 samples. Above about 9.2 on the delay knob at 48 kHz, or at 2 s at 96 kHz, the read index goes negative, and NaN gets into the feedback loop and stays. Use ((x % n) + n) % n. Files: `public/audio/audio-processors/delay-processor.js`
- [ ] **Rebuild the WASM, update checksums and baseline, add behavioural tests** (#1 #2, High) — Run the Emscripten build and update SHA256SUMS. Tests: release changes the output; output stays finite at 44.1, 48 and 96 kHz. Files: `scripts/build-filters.sh`, `scripts/filter-runtime.check.mjs`

## Phase 7 · Data boundaries

_One validation layer for everything that comes from outside._

- [ ] **Validate URL, saved settings and presets with one zod schema** (#8, High) — NaN passes the range checks; out-of-range values throw, and the error boundary takes over the app; partial saved objects drop required fields. Use safeParse and merge over DEFAULT_SYNTH_STATE. zod isn't installed yet. Files: `urlUtils.ts:122`, `branded.ts`, `initialState.ts`, `typedStorage.ts`
- [ ] **Add a reset path for corrupted saved settings** (#8, Medium)
- [ ] **Keep shared patch URLs durable** (#20, Medium) — Remove the 10 s timer that clears the URL. Add a format version parameter (v=1) and keep decoders for every past version, so links shared today still load after future parameter changes. Unknown or invalid fields fall back to defaults rather than failing the whole link. Files: `useURLSync.ts`, `urlUtils.ts`
- [ ] **Test URL round-trips and old links** (#20, Medium) — Round-trip every preset through saveStateToURL / loadStateFromURL; keep a fixture of today's URL format and assert it still loads in every later release. Files: `urlUtils.test.ts`
- [ ] **Fix preset bookkeeping** (#21, Medium) — Sort a copy rather than the imported array, guard localStorage reads, and show “modified” after edits or a URL load. Files: `usePresetsDropdown.ts:51`

## Phase 8 · Lifecycle

_MIDI and layout gating._

- [ ] **Clean up MIDI handlers and surface status** (#14, Medium) — Remove disconnected IDs and detach handlers. useAudio currently discards the error/retry state; show it in the UI. Files: `useMidiDeviceSetup.ts`, `useAudio.ts`
- [ ] **Gate the engine on unsupported layouts** (#19, Medium) — At ≤760 px, don't start audio, and release notes when the instrument is hidden. Files: `Minimoog.tsx`, `MobileMessage.tsx`

## Phase 9 · Polish

_Accessibility, onboarding, security headers and metadata._

- [ ] **Pointer events for wheels and keys** (#17, Medium) — Use pointer capture and pointercancel, honour disabled, name keys by note, and support Space/Enter. Files: `Wheel.tsx`, `WhiteKey.tsx`
- [ ] **Turn onboarding into a dialog** (#18, Medium) — Manage focus and Escape, and start audio directly from the user's gesture. Files: `OnboardingTooltip.tsx`
- [ ] **Use one CSP** (#22, Medium) — Restrict frame-ancestors and use 'wasm-unsafe-eval' where browsers support it. Remove the other copies. Files: `vercel.json`, `.htaccess`, `index.html`, `vite-security-plugin.ts`
- [ ] **Fix SEO and manifest metadata** (#23, Low) — Update og:url to www.minimoog.app, add a canonical URL and absolute image URLs, fix icon types and sizes, remove the Play C4 shortcut, and add a noscript fallback. Files: `index.html`, `public/manifest.json`

## After release

_Measure first._

- [ ] **Profile, then narrow store subscriptions and debounce persistence** (#15, Medium) — Every wheel move writes localStorage synchronously, and many hooks subscribe to the whole store. Files: `synthActions.ts:25`
- [ ] **Move modulation off main-thread timers** (#24, Medium) — May already be gone after v8. Files: `useModulationManager.ts`
- [ ] **Make worklet metrics honest; remove unused pooling** (#25, Low) — CPU and processing time are always reported as 0.

## Release testing

_Manual passes before calling it ready._

- [ ] **Chromium, Firefox and Safari** — Fresh start, power cycling, worklet failure, clipboard denied, suspended or interrupted audio. Include the Phase 4 checks [carried forward](audio-graph-readiness.md#carried-forward).
- [ ] **DSP at 44.1, 48 and 96 kHz** — Sustained playing, rapid retriggers, release tails, resonance extremes, finite output, stable node and memory counts.
- [ ] **MIDI hardware** — Connect, disconnect and reconnect; access denied; overlapping notes; panic; bend plus modulation.
- [ ] **Tablet layouts** — 761–979 px, landscape height, touch wheels, sliding across keys, pointer cancel, zoom.
- [ ] **Accessibility** — Keyboard-only use, VoiceOver/NVDA, onboarding focus, control names, visible focus, contrast, reduced motion.
- [ ] **Deployment and install** — Upgrade from a release with the legacy service worker; verify offline cold load and installed-app reopen, complete-release caching, failed-update rollback, explicit update/reload across windows, failed impulse response, storage clearing/eviction and install metadata. Phase 3 browser verification was completed by the maintainer; repeat against the final release candidate. See [Offline use and updates](offline-updates.md).
