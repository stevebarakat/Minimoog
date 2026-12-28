# Persistent voice architecture investigation

Original investigation record (historical), 2026-12-25. Baseline is `origin/main` at `c2a21c247103fbe75f234e838180c37e82383de1`, after PRs #15 and #16. Review branch: `test/persistent-voice-regressions` (consolidated from the local investigation). PR #17 and `fix/qwerty-key-ownership` are unchanged. No production files have been modified. Implementation awaits approval.

## Approved stabilization decisions

These decisions supersede all earlier pending-policy and alternative-acceptance notes in this historical investigation. They are explicitly approved. PR #19 implemented the first-note attack fix and PR #20 implemented released-tail power lifecycle (#7). PR #21 supplied the reviewed test foundation. PR #22 resolved pitch findings #2/#3/#9 and PR #23 resolved OSC3 activation #4. PR #24 resolved #5 and the preexisting first-note tracking defect. PR #25 resolved MIDI readiness #8. The URL-volume correction below resolves #6, completing all nine original architecture-audit findings; none remains an expected failure. Historical investigation and preparation results remain labeled as such.

**`VOICE_AUDIT_RED=1` is obsolete.** It exposed expected failures as ordinary failures. PR #26 resolved the last one and removed that mode, so the flag no longer changes the audit tests. Every command or red-mode result below that mentions it is a historical record, not a current verification step.

| Decision | Acceptance criteria for its focused stabilization PR |
| --- | --- |
| Power-off during an already released tail | Retire that tail on explicit application power-off; it must remain silent on power-on. Preserve still-held source ownership and sounding held notes. |
| Enable OSC3 keyboard control mid-note | Join the currently held note at its correct effective pitch before exposing gain, without retriggering the shared envelopes. Waiting for the next attack is no longer an accepted final behavior. |
| MIDI held before readiness | Preserve source ownership and sound the active still-held note when the first graph is ready. Never revive a note released before readiness; preserve last-held priority. |
| Master tuning and oscillator frequency knobs | Apply immediately to sounding notes, preserving the existing pitch smoothing, glide trajectory/deadline and ownership. An unrelated wheel event must contribute only its own bend. Deferred-until-next-note behavior is no longer accepted. |
| Invalid URL volume | Use the documented default volume **5** for the invalid field, preserve other valid patch fields and keep native gains finite. |
| Independent frequency clipping | Clamp tuned base frequency separately from bend, retain finite/footage safeguards, and reserve sample-rate-dependent headroom for both bend and modulation. Historical bend-inclusive saturation is intentionally superseded. |
| Modulation-depth response | Use interruptible **3 ms linear** ramps, including enable/disable; continue from the scheduled depth, reach exact zero, preserve raw signal phase/cadence and intrinsic bend. |

Follow the existing six-part stabilization breakdown. The envelope-lifecycle item is split into **1a: first-note initialization (merged PR #19)** and **1b: released-tail power lifecycle (merged PR #20)**. The approved composition architecture combines pitch/tuning and modulation continuity in one production PR after PR #21. Note/readiness handoff, OSC3 activation and invalid-volume containment retain their separate PRs. Existing neutral diagnostics will be tightened to these approved criteria in their corresponding fix PRs; unrelated expected failures are unchanged here.

## First-note implementation

Baseline: latest main `ad0899b`, merging PR #18 and PR #17. The clean baseline passed the complete gate (607 tests, including 14 expected failures). The first-note case failed at its designated zero-level assertion in ordinary red mode.

`useCoreAudioNodes` now initializes VCA gain through the native `.value` setter. Unlike only scheduling a set event, this setter initializes the synchronous current-value slot and queues the zero on the AudioContext timeline. The subsequently constructed loudness schedule therefore captures zero even when a scheduled-only initialization would still expose default gain 1. Graph initialization owns this operation; attacks and interrupted automation are unchanged. No oscillator creation, lifetime, connections, timers or pitch behavior changes.

The first-note case is now an ordinary passing test. Its original zero assertion is retained, with additional exact halfway-attack and peak checks to reject permanent silence. The former companion integrity test is redundant for this ordinary test and is no longer generated; all other diagnostics and companions are retained. There remain 13 unrelated expected failures, including preexisting first-note filter tracking.

Native validation uses `scripts/first-note-startup.check.mjs` against a **production build**, not a hook harness or development StrictMode replay. It loads the real page via URL state, clicks its real power control and dispatches a pointer note. It records the real VCA's native schedules. Oscillator/noise inputs are disabled; a DC calibration source connected to that actual VCA makes its envelope directly measurable through an analyser. All hardware destination connections are redirected through a zero-gain sink. This measures the application envelope and startup path, not full-patch filter/effects timbre or listening quality.

Before the fix, this production-page check exited unsuccessfully at all three requested/actual rates (44.1, 48 and 96 kHz): the first attack scheduled gain **1**. The corrected build must start at zero, produce nonzero rising output during the selected 0.866-second attack, continue rising later, and retain three oscillator starts with zero stops. No arbitrary timing slack is added to the unit contract; native measurements use the actual elapsed AudioContext time and configured attack mapping.

Run an isolated Chromium debugging profile on port 9224 and serve `npm run build` with `npm run preview -- --host 127.0.0.1 --port 4173`, then:

```sh
node scripts/first-note-startup.check.mjs /tmp/first-note-startup.json
```

`VOICE_APP_URL` overrides the page URL; `VOICE_BROWSER_URL` overrides the CDP target-list endpoint. The script navigates the isolated browser, clears its local storage and uses a fresh page/context per rate. Firefox/Safari, audible output, physical MIDI, OS interruptions and memory profiling remain unverified. The other stabilization defects are deliberately still present.

## Independent review scope

This PR contains diagnostics, shared test infrastructure, native-browser reproductions and this report. Production implementation remains paused. The numbered test groups and attribution table map directly to the original nine findings so they can be independently reviewed before implementation.

The proposed implementation sequence below is review context, not approval to implement it. Following independent review, #4 accepts an immediate in-tune join or waiting until the next attack. #7's candidate assertion still proposes discarding an unheld release tail on power cycling. Their observed symptoms are reproduced; those activation/power policies still require a product decision. The #8 diagnosis asserts ownership handback, not automatic sounding at readiness. The #9 diagnosis rejects an unrelated wheel-triggered tuning jump without choosing live versus next-note tuning. The invalid-volume default is also undecided; #6's NaN guard identifies the current bad-input path rather than prescribing parser behavior.

The native script is a reproduction tool: a successful process exit means its model comparisons and harness completed. Inspect each finding's `reproduced` field; success does not mean the production defects are fixed. Reported `/tmp` paths are local scratch evidence, not files supplied by the PR. The committed measurements and script let another reviewer produce their own JSON.

## Reproduction and attribution

The nine finding groups in `voiceArchitectureAudit.test.ts` run the actual voice factory, base oscillator, envelope gate, reactive Zustand store, MIDI message handler and modulation manager. They reuse the recording AudioContext. Filter attacks are inspected at the worklet message boundary, rather than asserting Phase 6 DSP behavior.

Each diagnostic was run as an ordinary test before being marked as an expected failure. All nine originally failed at the intended behavioral assertion. After the shared-model correction below, there are **11 expected-failure cases for those same nine findings**: mid-glide bend now covers positive, negative and centering gestures. The first-attack case no longer overrides a getter. Fifteen additional ordinary passing cases exercise live controls during attack, sustain and release. The known-defect cases use `it.fails`; `VOICE_AUDIT_RED=1` exposes the original failures for repeat verification. The power-tail assertion describes a proposed policy, not an approved change. The OSC3 diagnostic now accepts joining the held note or waiting silently until the next attack; remaining permanently silent is rejected.

```sh
# Obsolete since PR #26: no expected failures remain, so this flag has no effect.
# VOICE_AUDIT_RED=1 npx vitest run src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts
npx vitest run src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts
```

Historical attribution below comes from comparing main with `b3422dc`, the merge of PR #14 immediately before the refactor. Historical code paths were inspected; the older application was not separately browser-tested. “Mixed” means the current failure is confirmed but part of the underlying weakness predates #15.

| Finding | Independent reproduction on merged main | Cause and historical attribution |
| --- | --- | --- |
| 1. First loudness attack | With a VCA zero already scheduled and its getter still reporting the native default 1, the first attack schedules 1 instead of 0. Native rendered output independently confirms the skipped attack. | **New full-attack skip.** `useLoudnessEnvelope` constructs `LinearAutomation` from the getter once; its owned model retains 1 even after the actual VCA becomes zero. The old hook read the getter at attack time. It could also jump to 30% if called before the scheduled zero was reflected, so that older startup discontinuity must not be called newly introduced. |
| 2. Bend during glide | A4→A5, two-second glide, wheel moved after 500 ms: effective pitch reaches 466.1638 Hz after the production 3 ms retune, rather than approximately 291.7020 Hz on the still-running trajectory. | **New regression**, specifically the #15 P2 wheel correction. The wheel effect calls `setFrequency(destination, .003)`; its hold cancels the remaining glide. Previously wheel detune did not cancel the frequency ramp, although that path had other composition defects. |
| 3. Moving modulation depth | Establish a constant nonzero modulation signal at 150 cents. Change depths 90/80/70/60 at half the 16 ms update interval: all observed detunes are zero. | **New suppression behavior.** Every depth change replaces `applyModulation`, so the factory cleans up/re-registers it. Cleanup now resets detune to zero, and every new interval waits another 16 ms. Earlier registration was mainly attack-driven and had its own stale-depth behavior. Fix depth continuity without restoring retained detune on disable. |
| 4. OSC3 keyboard control | Play A5 while OSC3 keyboard control is off, then enable it. Its gain becomes positive but effective pitch remains the startup A4-range value 220 Hz instead of the held note's 440 Hz. | **New audible stale-pitch regression.** OSC3 never receives the held note while control is off; the gain effect unmutes it without synchronizing pitch. The previous per-note source remained silent until another attack. Immediate joining versus next-note activation requires a product decision. |
| 5. MIDI filter tracking | Full keyboard tracking, cutoff knob −2, filter modulation off: hold MIDI C4, then C5. The C5 attack message starts at 503.5906 Hz (C4), rather than 2417.6582 Hz (C5). The committed test now holds G4 instead of C4, and tracks the first-note case separately (see the final corrections). | **Mixed.** The new source gate attacks before publishing the active note. The filter hook closes over the prior rendered state; merely swapping those two synchronous calls will not repair that closure. The old non-glide overlap used a 15 ms deferred attack, usually allowing a render first; old immediate/glide paths already had the stale-state risk. |
| 6. Invalid URL volume | Load `?osc1_waveform=sawtooth&osc1_freq=0&osc1_range=8&osc1_enabled=true&osc1_volume=bad`. URL decoding produces NaN. A native-style non-finite AudioParam rejection escapes the factory's update effect. Chromium separately confirms that native rejection. | **Mixed: preexisting invalid-state acceptance, new uncaught effect failure.** `createVolumeRange` comparisons do not reject NaN; `calculateVolume` propagates it. The old volume/update effects caught native exceptions. The persistent factory's unconditional update effect has no containment and also runs before a first note. No complete URL schema overhaul is proposed. |
| 7. Interrupted release tail | Release the note, advance 20 ms into its tail, suspend, wait in wall time, then resume without another note-off. The VCA is still positive. Native samples show the tail resumes after the audio clock has frozen. | **Mixed, with product policy required.** Suspension always freezes audio automation. Previously non-glide release stopped voices, hiding the frozen VCA for those voices; glide-on voices, noise and external input could already expose it. The new persistent voices expose it in the normal non-glide path too. This differs from a physically held note intentionally continuing after power returns. |
| 8. Early MIDI ownership | Hold MIDI C4 before the first context becomes available. After readiness, press and release C5. The MIDI pressed set still contains C4, but the voice gate returns null and releases instead of handing back to C4. | **New ownership/handback regression.** The context-dependent cleanup clears `held` on null→first-context as well as replacement. Earlier MIDI ownership lived in its pressed set and survived for later handback. Automatically sounding the early-held note at readiness is a separate policy: early notes were not automatically replayed by the old implementation. |
| 9. Master tune | Hold A4, change master tune by one semitone, then move the wheel by one step (4 cents). Pitch ratio is 1.0619138 (104 cents) instead of 1.0023132 (4 cents). | **Mixed.** Non-live master tuning predates #15. The new wheel effect reads the updated tuning ref and commits that deferred semitone during an unrelated wheel gesture. The test allows either immediate or next-note master tuning, but forbids an unrelated wheel event being the commit trigger. |

The 8-foot range's existing factor of 0.5 is deliberately retained in these expectations. Effective voice pitch is frequency × 2^(detune/1200). The modulation diagnostic uses a constant unit signal so a natural vibrato zero crossing cannot explain the failure. The filter cutoff is chosen below saturation so the tracking difference cannot be masked by the cutoff clamp.

## Native Chromium evidence

`scripts/voice-architecture-audit.mjs` adds isolated native checks for first-note attack, mid-glide bend, moving modulation depth and a released tail interrupted by suspension/resumption. It imports the actual hooks in a React harness with three persistent oscillators. Its mixer/VCA/analyser path bypasses filter/effects. A DC calibration source makes envelope gain directly measurable; it is not an additional voice oscillator. Hardware output receives only a zero-gain sink.

Executed with Chrome for Testing **143.0.7499.4**, headless on macOS, at requested and actual **44,100 / 48,000 / 96,000 Hz**. All four cases reproduced at all three rates. A fifth check at each rate verified native non-finite AudioParam rejection. No per-note oscillator creation occurred: each harness created three voice oscillators across its sequence.

| Actual rate | First-note RMS at about 53 ms (correct gain upper bound) | Mid-glide rendered fundamental after bend | Release RMS before suspend → after resume | Detune during eight depth edits |
| --- | --- | --- | --- | --- |
| 44,100 Hz | 1.0 (0.0603) | 466.1637 Hz | 0.7117 → 0.6984 | 0 cents at every observation |
| 48,000 Hz | 1.0 (0.0616) | 466.1643 Hz | 0.7115 → 0.6968 | 0 cents at every observation |
| 96,000 Hz | 1.0 (0.0616) | 466.1640 Hz | 0.7091 → 0.6943 | 0 cents at every observation |

For the first note, each native getter reported 1 after zero was scheduled; output was actually silent before attack. The model then explicitly wrote 1 on attack, despite a selected 0.866-second attack. This establishes a concrete initialization defect independently of hypothetical short-ramp render-thread races. The scheduled value/getter distinction is consistent with the [AudioParam processing model](https://webaudio.github.io/web-audio-api/#dom-audioparam-value).

For glide, the original two-second ramp deadline was replaced with a deadline about 1.5 seconds earlier. Native frequency reached the bent destination while the original trajectory should still be around 293 Hz; interpolated zero crossings independently confirmed the rendered destination frequency. These are observations of the defective implementation, not relaxed acceptance tolerances for a fix.

For modulation, a stationary wheel yielded 150 cents; repeated depth edits reset it to zero; stopping the gesture allowed it to return to 54 cents at depth 60. Native triangle-wave samples independently showed approximately **239.9117 Hz at rest → 220.0000 Hz while editing → 226.9703 Hz after stopping**, matching suppression and recovery of detune. These are parameter traces and rendered samples with a deterministic constant modulation signal, not a listening test or a complete measurement of the app's LFO waveform.

For the tail, the audio clock remained exactly frozen during a wall-time wait longer than the entire selected release. No extra release was sent while suspended. Native VCA output resumed positive afterward. This specifically closes the hole in the existing browser check, which sends a second release during suspension and therefore resets the gate.

The native non-finite check establishes the platform rejection only. The React effect escape and URL parsing are exercised together in the integration diagnostic, with a local native-style finite-value guard. Findings 4/5/8/9 have integration reproductions, not separate full-app browser measurements in this investigation.

Reproduce with Vite at port 5173 and an isolated Chromium debugging profile at port 9224:

```sh
node scripts/voice-architecture-audit.mjs /tmp/voice-architecture-native.json
```

`VOICE_BROWSER_URL` and `VOICE_APP_URL` override these endpoints. Like the existing browser scripts, this navigates the isolated browser page and modifies its test patch. It leaves the page at about:blank. The original native results are in `/tmp/voice-architecture-native.json`; the updated model comparison run is in `/tmp/voice-model-native.json`, and its ordinary failing assertions are in `/tmp/voice-model-red.log`.

## Testing foundation and control changes during sounding notes

The eager getter was a shared-model defect, not just an omitted startup test. It made every getter read synchronously evaluate the latest scheduled value, hiding the separation between control-side scheduling and render-side observation. Direct assignments also changed the initial baseline instead of recording a set at currentTime.

The test-only follow-up corrects that foundation before production fixes:

- `RecordingParam` now lives in `src/test/recordingAudioParam.ts`, independent of Vitest, so the same oracle can be compared with native browser samples. `.at(time)` evaluates the current automation event list; `.value` returns a separately cached current-value slot. Scheduling, cancellation, hold, and reading the oracle cannot publish a new slot value. A direct `.value` assignment synchronously changes the slot and records a set at currentTime, matching the [AudioParam setter contract](https://webaudio.github.io/web-audio-api/#dom-audioparam-value).
- The recording context publishes snapshots after complete 128-frame blocks while its audio clock runs. The default publishes the last sample, matching the measured Chromium getter; a first-sample mode separately exercises the specification-style boundary without claiming to emulate Firefox or Safari. Reads do not cause rendering. Suspended audio time/publication stays frozen while wall timers can run. The existing continuous test timeline is retained for exact event/deadline assertions; it is **not** a full model of native currentTime quantization, thread/message latency or OS scheduling.
- Sixteen new helper cases protect queued sets, cached ramp reads at three sample rates, setter scheduling, first-ramp anchoring, same-time event ordering, hold versus stale getter, and suspension. Native source single-use checks remain intact.
- Existing voice assertions use `.at(currentTime)` when they mean exact scheduled gain/pitch, rather than assuming a getter is an exact schedule oracle. Their numerical targets, deadlines, precision and graph/lifetime assertions are retained. The complete first-attack call trace now also includes the initialization setter's set event, which the old fake omitted. No extra timing slack is introduced.
- The startup diagnostic uses the shared unrendered default slot directly; its special getter override is removed. Other diagnostic fixtures explicitly process their initial zero before constructing the envelope, isolating their own failure from the already-confirmed startup defect.
- Fifteen passing cases vary positive bend, negative bend, centering, modulation disable and wheel-to-zero during **attack, sustain and release**. They assert effective frequency × detune, envelope continuity with an unchanged gate schedule, unchanged source ownership and graph identity, and release reaching its original zero deadline. The three expected-failure glide cases cover the same pitch gestures while a glide is unfinished. Rapid nonzero modulation edits, live OSC3 activation and master-tune/wheel interaction remain explicit expected failures, not just topology checks.

The test matrix for each fix PR should cross the relevant controls with first attack, attack in progress, sustained note, unfinished glide, release in progress and suspension/readiness transitions. Test the gesture while sound already exists, then continued sound, handback and final silence. Assert intended musical output and schedules as well as allocation counts. Volume/enable/waveform edits and filter tracking should receive the same treatment when their affected fix is implemented; any newly discovered defect must be reproduced and classified separately before expanding production scope.

The native audit successfully compared this shared oracle against rendered OfflineAudioContext samples in **18 comparisons** for interrupted hold, cancellation, duplicate ramp endpoints, direct setters, implicit ramps and a setter during a paused ramp, at all three sample rates. It also compares queued versus render-published getters. The largest sample error was **8.8611 × 10⁻⁸**, within the Float32 numerical bound. Native queued/direct-setter/render-published getter checks passed too. The error bound is numerical precision, not a timing tolerance. The four original timing behaviors still reproduced at all three actual sample rates.

`.at(time)` evaluates the **current** event list; it is not a record of historical samples already rendered before a later edit. It does not sum connected AudioParam inputs, render waveforms, model every WebIDL/range rule or validate concurrency. The context uses one deterministic render/timer interleaving and does not determine graph-processing reachability. Temporarily restoring the eager getter made **13 helper cases fail**; the corrected implementation was restored before the full gate. The local native finite-value and statechange fixtures remain explicit. General API-shape stubs in `src/test/setup.ts` are not scheduling or signal models; tests claiming those behaviors must use the recording harness or native rendering. Native checks are still necessary for timing, signal and browser behavior.

## Proposed implementation sequence — approval required

Each fix PR should include its corresponding diagnostic as an ordinary passing regression, first demonstrating the intended red assertion on its own base. Keep the remaining confirmed cases as expected failures until their own fixes land. No existing assertions need to be weakened. Product-dependent assertions must be finalized explicitly with the approved policy, rather than silently redefined.

1. **Envelope initialization and explicit power lifecycle — findings 1 and 7.** Seed the loudness automation from the graph owner's known zero baseline, rather than an asynchronous getter. Coordinate explicit power-off with the gate so an already-released tail can be retired on the audio timeline while still-held ownership remains intact. Preserve native hold and compatibility-fallback continuity during ordinary interruptions. Likely production files: `useLoudnessEnvelope.ts`, `useEnvelopes.ts`, and the narrow power boundary in `useAudio.ts` / `useAudioContextManagement.ts` / `src/hooks/useAudioContext.ts` as inspection of that callback wiring requires. Tests: first-ever attack without StrictMode replay, released versus held power cycles, suspended note-off, retrigger and existing fallback tests. Risk: confusing explicit user power-off with browser/OS interruption, or reviving a released gate.
2. **Pitch trajectory updates — findings 2 and 9.** Keep one owner for frequency automation. Add a bounded operation that transforms the effective current pitch and outstanding ramp targets when tuning/bend changes, retaining the original glide deadline and existing short smoothing where applicable. Record which tuning state the current trajectory represents; do not pull deferred state into an unrelated wheel event. Likely files: `useOscillatorFactory.ts`, `baseOscillator.ts`, `linearAutomation.ts`, and `src/types/oscillator.ts`. Tests: both bend directions, multiple mid-glide changes and centering, original glide deadline, master tuning under the approved policy, effective frequency-plus-detune, native/fallback interruptions. Risk: accidentally restarting glide or applying bend twice. No extra sources, summing graph or comprehensive audio-rate bend/modulation redesign is proposed.
3. **Modulation depth continuity — finding 3.** Retain one writer/interval per registered voice and read current depth without unregistering on every nonzero wheel move. Reset detune on actual deactivation/zero/graph cleanup; preserve those #15 P2 contracts. Likely files: `useModulationManager.ts` and, only if necessary, its registration effect in `useOscillatorFactory.ts`. Tests: edits faster than one tick, moving to zero, switch-off, both bend directions, no timer/node growth. Risk: fixing suppression by reintroducing stale detune after disable.
4. **Explicit note data and readiness handoff — findings 5 and 8.** Pass the intended note into filter-attack tracking instead of relying on a subsequent React render. Preserve the existing ordered source ledger across null→first-context; distinguish that transition from real graph/context replacement. The MIDI pressed set must not become a competing priority system. Likely files: `useEnvelopes.ts`, `useFilterEnvelope.ts`, `useKeyboardControl.ts` (share the existing calculation without changing its mapping), and the narrow envelope types in `src/types/audio.ts`. Change the MIDI handler only if its synchronization boundary requires it. Tests: C4→C5 and handback with glide on/off, pre-ready overlap, release-before-readiness, replacement, same-pitch and different-pitch cross-source ownership. Keep the 200 ms delay and Phase 6 worklet/DSP behavior unchanged. Risk: replaying an already-released note, resetting source order, or changing filter scaling.
5. **OSC3 keyboard-control handoff — finding 4.** On the approved activation boundary, synchronize the oscillator with the currently owned note before exposing its gain. Use parameter updates without retriggering all envelopes or allocating/replacing a source. Likely files: `useEnvelopes.ts` and `useOscillatorFactory.ts`, with a narrow voice synchronization method/type if needed. Tests: never-played and stale previously-played OSC3, toggles during a held glide, bent notes, idle silence, stable graph identity. Risk: audible startup pitch or an unintended envelope retrigger. Keyboard-off free-running mixer behavior remains out of scope.
6. **Invalid oscillator parameter containment — finding 6.** Add targeted finite-volume handling at the URL/native boundary and contain a failed update. Reuse the existing URL volume default under the proposed policy; retain or mute a safe voice if an invalid value reaches the native boundary. Ensure failed initialization/update cannot retain a partial source/connection. Likely files: `src/utils/urlUtils.ts`, `useOscillatorFactory.ts` and/or `baseOscillator.ts`; the exact smallest boundary should be selected after approval. Tests: malformed volume on initial load and on an existing voice, native rejection, safe subsequent valid edits, no leaked sources/connections. This is not the roadmap's complete URL-schema work. Risk: swallowing a native error while leaving unsafe or misleading audio state.

Land the test-model and live-control foundation as a **separate test-only PR first**, followed by these six focused fix PRs. This keeps the model correction reviewable independently of application changes. The shared diagnostics/native script can be split into the corresponding PRs. Suggested priority: envelope initialization, invalid-parameter containment, pitch, modulation, note/readiness, OSC3. The last two can share an explicit current-note synchronization boundary while remaining separately reviewable.

## Product decisions before those fixes

Recommended policies, requiring approval:

- **Power:** discard an already-released tail on explicit power-off; retain still-held source ownership and resume it coherently. Do not silently turn power cycling into MIDI panic or release another input's ownership.
- **OSC3:** enabling keyboard control while a note is held joins that note at the correct effective pitch, without retriggering the shared envelopes. Alternative: keep OSC3 silent until the next attack. Neither choice adds the deferred keyboard-off drone.
- **Early-held MIDI:** preserve ownership and sound the last still-held note once the first graph is ready, as the current readiness comment intends. Released-before-ready notes remain silent. Alternative: retain ownership for later handback but wait for a new note event before sounding. Real context replacement remains a separate invalidation boundary.
- **Master tune:** apply it live to the held note and remaining glide, without retriggering envelopes. Alternative: apply consistently on the next attack; a wheel event must never unexpectedly commit it.
- **Malformed URL volume:** use the parser's existing default value 5 for that invalid field, preserve other valid fields, and guard the native boundary. Do not discard an entire otherwise-valid patch or expand to a complete URL validation redesign.

## Validation and limits

Clean baseline: full quality gate passed with **498 tests / 56 files**, ESLint, Stylelint, application/test TypeScript checks, byte-for-byte filter rebuild, **37 filter runtime checks**, production build, filter distribution/source/notices validation, and **six audio/offline asset checks**. The complete quality gate also passed with the investigation files: **507 tests / 57 files**, consisting of the original 498 passing contracts and nine verified expected failures. ESLint, Stylelint, both TypeScript checks, filter rebuild/runtime/distribution checks, production build and all six audio/offline checks passed. The investigation adds one test file, one native diagnostic script and this report; production remains unchanged.

The testing-foundation follow-up also passed the complete quality gate: **540 tests / 57 files**, comprising **529 ordinary passing tests and 11 verified expected failures** for the original nine findings. This adds 16 helper cases, 15 passing live-control cases and two additional glide-direction reproductions to the initial investigation. All 18 native model/sample comparisons passed, and all four native timing reproductions remained confirmed at actual 44.1, 48 and 96 kHz. Production files and PR #17 remain unchanged.

The fake now separates control schedules from render-published snapshots as described above. It still does not render sample output, simulate native thread interleaving, hardware, scheduled source lifetimes or browser memory. Statechange and non-finite native rejection use explicit local fixtures; stale getters are now part of the shared model. Wall-clock and audio-clock advancement remain distinct for suspension cases.

The review's **short-ramp audio-thread race**, **Firefox waveform updates**, and **OS/browser interrupted AudioContexts** remain unconfirmed concerns. The current implementation does reapply waveform configuration on gain-only updates, which warrants Firefox measurement, but code inspection alone does not establish an audible Firefox regression. Explicit Chromium suspend/resume does not verify interruption recovery. None of those theoretical concerns is included in the confirmed-defect count or used to justify unrelated changes.

Still required after the fixes: rerun these diagnostics as ordinary passing tests, the existing regression/pitch/short-press contracts, flat oscillator/gain/connection counts over repeated notes, native hold/fallback tests and the complete quality gate. Expand moving-wheel checks to real LFO sample traces and repeat the corrected edge cases through the full app. Firefox/Safari, real hardware listening, physical MIDI/microphone, device/OS interruptions, long-running memory/GC profiling and full filter/effects sample-rate validation have not been performed here.

## Independent review corrections (PR #18)

This section supersedes the original acceptance-test limitations and counts above. No production code is changed. Claude's eleven review findings are addressed as follows:

| Review item | Correction |
| --- | --- |
| 1. Unrelated errors could satisfy it.fails | Only assertions inside `defect()` can produce a `ConfirmedDefect`. Every expected-failure case has an ordinary, separately registered fixture-integrity companion that rejects unmarked assertions and exceptions. The companion is necessary because Vitest can invert hook failures as well. Unexpected body exceptions return normally from the expected-failure body so it.fails itself rejects them; the ordinary companion also reports the original error. A scratch fixture throwing TypeError makes the run unsuccessful. Teardown errors are also retained for the companion. |
| 2. Live tuning alternatives rejected | Settle the tuning gesture for 10 ms before sampling the starting pitch, then verify the unrelated wheel move contributes only four cents. This accepts live or next-attack tuning. |
| 3. Parser fix rejected / fragile gain index | Remove the NaN precondition and positional finite-value spy. The shared model rejects invalid native writes. The test invokes the real URL decoder, accepts safe parser defaults or a rejected patch, and checks finite gains reached by oscillator graph edges. Valid volume decoding has separate ordinary tests. |
| 4. Power path bypassed / held gate lost | Exercise real `useAudioContextManagement` → `useAudioContext` initialization, power-off and power-on, supplying only the host AudioContext and toast provider. The reactive audio-context store action is real. An ordinary held-MIDI-source test requires positive VCA gain and correct pitch after power cycling, followed by final release silence. |
| 5. OSC3 policy premature | Accept either silence until the next attack or an in-tune immediate join; a silent voice must actually join the next attack. Test both an unplayed oscillator and an oscillator with an older pitch. |
| 6. Real VCA initialization bypassed | Fixtures use `useCoreAudioNodes`; the first-attack case constructs the actual core/envelope hooks, lets the initial zero render for 50 ms, then attacks. Both the core direct-value initialization and envelope known-zero seed alternatives pass in scratch copies. Native harness also uses the real core hook. |
| 7. Incomplete fixes accepted | Glide checks include the original trajectory midpoint and original deadline, not just the post-bend point. Modulation is observed every millisecond between edits. Filter attacks start on nonzero-tracked G4, proceed to C5 and hand back to G4; the first G4 attack has its own test. MIDI handback checks pitch, a positive settled envelope, live/routed/open source gain and final release silence, not just UI state. |
| 8. Removal tested without nonzero modulation | Each removal case first requires 150-cent modulation or the expected off-center bend. |
| 9. Invalid parameter inputs / unsupported behavior | Set, ramp, cancel and hold reject non-finite/negative times atomically; values must be finite representable floats, including direct assignments. Eight additional validation cases check no schedule/value mutation on rejection. The oracle deliberately retains double arithmetic. Out-of-order scheduling, past-time clamping, edits after a future hold, WebIDL conversion details and other automation methods are unsupported; no claim of general Web Audio conformance is made. |
| 10. 3 ms timing | The existing 3 ms pitch smoothing is explicitly retained: ordinary bend tests assert that the bend starts at the old pitch, is under way at one and two milliseconds, and arrives at three (see the final corrections for the implementation-neutral form). The 10 ms tuning-settle wait does not change the wheel's 3 ms contract. |
| 11. Native partial suppression / successful exit | Report the fraction of suppressed observations and mark any observed zero during the gesture as reproduced. Default diagnostic mode remains; `--verify` exits nonzero for defect observations. Native checks now use real core and power hooks, include held-gate survival, and sample continued glide plus its endpoint. |

The related oscillator frequency-knob defect is a second #9 tuning case, independent of master tune. There are now 13 expected-failure cases, including both OSC3 histories and both tuning controls. All 13 are rerun with `VOICE_AUDIT_RED=1` to verify their intended behavioral mismatch; integrity companions must pass. Power-off retirement of an unheld tail remains a labeled candidate policy, separate from the existing held-note preservation contract. No comprehensive bend/modulation architecture change or 10 ms wheel smoothing is approved here.

Scratch experiments operate only in `/tmp/minimoog-review18-scratch`, with repository production files untouched. Rejected experiments: a shared fixture exception, instantaneous bend, a 4 ms modulation restart, modulation forced to zero, a glide frozen after its initial bent point, a suspension handler silencing held notes, a UI-correct but silent MIDI handback, and filter tracking corrected on presses but stale on handback. Accepted alternatives: live tuning for both knobs, parser defaulting to five, core direct VCA initialization, envelope known-zero seeding, and OSC3 waiting for the next attack. Scratch changes are restored between experiments. These targeted experiments are not proposed production patches or evidence of a complete fix set.

Native verification: the strengthened Chromium harness completed all 18 sample/model comparisons at actual 44.1/48/96 kHz. `--verify` exited 1 for twelve defect observations; a diagnostic-mode run exited 0 and retained its JSON evidence. Suppression fractions and glide continuation data are included in the reports. Finite-value rejection (finding 6's platform check) is excluded from the defect-exit count. Held gates survived application power cycling. No listening, physical MIDI, Firefox/Safari, OS interruption or memory validation is claimed.

```sh
node scripts/voice-architecture-audit.mjs /tmp/voice-diagnostic.json
node scripts/voice-architecture-audit.mjs /tmp/voice-verification.json --verify
```

Final review-correction quality gate: **570 tests across 58 files: 557 ordinary passes and 13 verified expected failures**. All thirteen ordinary fixture-integrity companion tests passed. ESLint, Stylelint, app/test TypeScript checks, exact filter rebuild, 37 filter runtime checks, production build/distribution validation and six audio/offline checks passed. The ordinary red-mode run failed exactly thirteen times at the designated behavioral assertions, with 29 ordinary diagnostics/integrity cases passing. Production files and PR #17 remain unchanged.

## Final review corrections (PR #18)

This section supersedes the counts above. The follow-up review of `e0f837b` found three blockers and three smaller issues. All are corrected in test files, the native script and this report; no production code is changed.

| Review item | Correction |
| --- | --- |
| Hung tests counted as confirmed defects | Vitest lets a timeout satisfy `it.fails`. `diagnose()` now stops a stalled body after four seconds of real time, before Vitest's own timeout, with an error that is not a `ConfirmedDefect`. The integrity companion also requires that the body finished. Power changes run the fake clocks while they are pending, so a fix that fades before suspending is accepted. |
| Bend checks tied to `frequency` and a straight line | Bend tests compare effective pitch, `frequency × 2^(detune/1200)`. The bend must start at the old pitch, never reverse, be partway at 1 and 2 ms, and arrive at 3 ms. Either AudioParam and any monotonic curve may carry it. |
| `--verify` passed with modulation disabled | Strict mode also requires healthy results: rendered pitch within one cent of 150 cents at rest and 54 cents after the sweep, a nonzero first note that is still rising, and a release tail that exists before a truly frozen suspension. Diagnostic mode's exit code is unchanged. |
| First-note filter tracking mixed with the overlap finding | #5 now covers only the overlapping C5 attack and the handback to G4. The first note's missing tracking predates PR #15 and has its own expected failure, labeled `preexisting`. Labels name G4, the note actually played. |
| Weakened oscillator count | The native script again requires exactly three oscillators per run, as well as live voice identities. |
| Native glide tolerance | `currentTime` advances once per hardware callback and the getter publishes a block's last sample, so a correct glide could read one callback plus one sample late. The bound is now one callback (`baseLatency`) plus one 128-frame block, converted to Hz by the glide's slope: 0.78 to 0.96 Hz here. The endpoint read waits the same time and keeps its Float32 bound. |

There are now **14 expected failures**: 13 cases for the original nine findings, plus the preexisting first-note case. With `VOICE_AUDIT_RED=1` all 14 fail as a `ConfirmedDefect`, and all 14 integrity companions pass.

Scratch experiments, with repository production files untouched:

- **Accepted by the audit tests:** the full correct set, and variants using core VCA initialization, OSC3 waiting for the next attack, the URL parser default, live master tuning, store-driven power-off, a 10 ms fade before suspending, and a detune-based bend. That last variant fails six existing `voicePitch` cases because the scratch version does not combine bend with modulation.
- **Rejected by unit tests:** instantaneous, stepped and 10 ms bends; a glide that stops, runs 20 ms late or ends 20 ms late; a 4 ms modulation restart; modulation forced to zero; filter tracking missing on handback or on the first note; per-note oscillators; power-off silencing held notes; and a silent MIDI handback. Two hanging fixtures, a stalled test body and a suspension that never completes, fail both the diagnostic and its companion.
- **Native `--verify`, four browsers at once:** exit 0 for three runs of the correct set, the detune-based bend and the fading power-off. Exit 1 for current code (12 defect observations), disabled modulation, the 4 ms restart, both 20 ms glide errors and per-note oscillators. Diagnostic mode on current code exits 0. The single-callback lag behind the earlier false report did not recur in these runs; its recorded 0.624 Hz error is inside the new 0.932 Hz bound at 48 kHz.

**Still undecided:** the power-off tail (#7), OSC3 activation (#4), sounding early-held MIDI at readiness (#8), live versus next-note tuning (#9) and the malformed-volume default (#6). See "Product decisions before those fixes". #7's assertion remains a candidate policy; the other tests accept the listed alternatives.

Quality gate: **574 tests across 58 files: 560 ordinary passes and 14 verified expected failures**. ESLint, Stylelint, app/test TypeScript checks, exact filter rebuild, 37 filter runtime checks, production build/distribution validation and six audio/offline checks passed. Production files and PR #17 remain unchanged.

### First-note verification results

The focused change passed the complete local quality gate: **606 tests / 59 files, comprising 593 ordinary passes and the same 13 unrelated expected failures**. ESLint, Stylelint, application/test TypeScript checks, byte-for-byte filter rebuild, 37 filter checks, production build/distribution validation and six audio/offline checks passed. The core-node test retains its scheduled zero and master-one assertions, using the shared recording model to represent the native setter; it additionally asserts the readable zero. The added midpoint check uses double-precision arithmetic tolerance, while the original zero and peak assertions are exact. No timing deadline was relaxed.

Chrome for Testing 143.0.7499.4, headless macOS, production preview, fresh browser storage/service workers and disabled HTTP cache per page:

| Requested / actual rate | First scheduled gain | Early VCA RMS | Later VCA RMS | Oscillator starts / stops | Page errors |
| --- | --- | --- | --- | --- | --- |
| 44,100 Hz | 0 | 0.057094 | 0.291594 | 3 / 0 | 0 |
| 48,000 Hz | 0 | 0.061675 | 0.298692 | 3 / 0 | 0 |
| 96,000 Hz | 0 | 0.064682 | 0.298682 | 3 / 0 | 0 |

Each attack retained the configured 0.8660254038-second deadline. Early output was positive and below the gain implied by the actual elapsed AudioContext time, then continued rising. This same production-page check failed before the fix at each rate with first scheduled gain 1. Raw local evidence: `/tmp/attack-startup-before.json` and `/tmp/attack-startup-after.json`. Measurements are DC calibration of the application's real VCA, not listening tests or full filter/effects validation. The remaining stabilization items are unimplemented.

## Released-tail power lifecycle implementation (finding #7)

Baseline: latest main `b3eabda`, merging PR #19. The clean complete gate passed with **606 tests / 59 files**, including 13 expected failures. Running #7 as an ordinary test before changing production failed at the intended assertion: the resumed released envelope remained positive instead of zero. Additional pre-fix tests also rejected explicit power-off after browser suspension and a mixed-source cycle ending in an unheld release. These are the existing mixed-attribution defect described above, not a new claim about browser suspension itself.

The actual application power-off handler now synchronously notifies the context's envelope owner **before** awaiting suspension. `audioPowerLifecycle` records explicit instrument intent separately from native context state; it owns no audio resources. The loudness envelope tracks whether its gate is held. An explicit off cancels a released schedule and sets its owned automation to exact zero at `currentTime`; a held gate keeps its schedule and ownership. The intent persists until explicit power-on, so a final note-off arriving while native `suspend()` is still pending also closes the VCA immediately. A note released while fully off remains silent when power returns. Clearing off intent restores normal release behavior after power-on. The review corrections below define how refused, late and superseded transitions settle.

Browser/OS suspension does not send this notification. A release already in progress therefore freezes and resumes naturally under ordinary context suspension. No generic `statechange` handler treats suspension as instrument power-off. An explicit off still retires a tail if the browser has already suspended the context. Power-on reuses the existing context and graph. Subscription cleanup follows envelope/graph teardown; retired callbacks cannot write to retired parameters or unregister a replacement graph's callback. Context keys are weak. No oscillator, gain, connection, filter, modulation, input ledger or pitch behavior is changed, and no wall-clock audio scheduling is introduced.

The #7 acceptance test is now ordinary, retaining the exact-zero assertion and the real `useAudioContextManagement` → `useAudioContext` power path. Only its expected-failure wrapper and redundant integrity companion are removed. All **12 unrelated expected failures** and their integrity companions remain. New ordinary coverage checks browser-only suspension, off while already suspended, MIDI/pointer priority and handback, note-off while powered off, note-off during a pending suspension, retired-envelope cleanup and context-specific notification ownership. The existing held-note case additionally requires a positive normal release after power-on, then final silence. Graph event snapshots stay identical over mixed-source power cycles.

### Finding #7 verification

The complete quality gate passed after the review corrections: **622 tests / 60 files, comprising 610 ordinary passes and 12 expected failures**. ESLint, Stylelint, application/test TypeScript checks, byte-for-byte filter rebuild, **37 filter runtime checks**, production build/distribution/source/notices validation and **six audio/offline asset checks** passed. The unrelated red-mode diagnostics continue to fail at their designated behavioral assertions, with integrity companions passing.

Native checks ran in **Chrome for Testing 143.0.7499.4, headless macOS**, at requested and actual **44.1, 48 and 96 kHz**. Two paths were exercised:

```sh
# Native hook/core/power path, focused strict verification of #7;
# diagnostic mode and all-findings --verify remain available.
node scripts/voice-architecture-audit.mjs /tmp/tail-native-hooks.json --verify-power

# Production build, real page, DOM power button, pointer and QWERTY events.
# Uses the preview and isolated Chromium setup documented above.
node scripts/first-note-startup.check.mjs /tmp/tail-native-app.json --verify-power-tail
```

Both exit 0. The hook run also retained all 18 native sample/model comparisons, held-gate and persistent-source checks; it rejects unfixed main at all three rates. The complete `--verify` run reports only the six expected observations for the unfixed #2 and #3.

**Correction:** the first version of the production-page check (commit `02dbddc`) also passed on unfixed main, so its reported silence was not evidence for this fix. Its patch released in about 90 ms, and it could wait several seconds for the power control before clicking, so the tail usually ended by itself. Those measurements are withdrawn. The check now plays a fresh note with a 0.866-second release, clicks power-off during it, and requires the scheduled release to be unfinished before the click, at suspension and when measured after power-on. If the release has ended, it fails as inconclusive.

The corrected check ran three times against each build, with three browsers in parallel:

| Build | 44.1 kHz | 48 kHz | 96 kHz |
| --- | --- | --- | --- |
| Unfixed main `b3eabda` | Rejected 3/3: released tail resumed | Rejected 3/3: released tail resumed | Rejected 3/3: released tail resumed |
| First PR version `02dbddc` | Rejected 3/3: release cut after a refused power-off | Rejected 3/3: same | Rejected 3/3: same |
| Corrected PR | Passed 3/3 | Passed 3/3 | Passed 3/3 |

Production-page RMS of the actual VCA using DC calibration (hardware output muted), first corrected run:

| Requested / actual rate | Tail before off | Release left at suspension | After explicit off/on | After browser-only resume | Release after refused off | Release after off during browser suspension, then on | Held note after off/on | After keyup while off |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 44,100 Hz | 0.520 | 0.810 s | **0** | 0.321 | 0.346 | 0.330 | 0.265 | **0** |
| 48,000 Hz | 0.521 | 0.809 s | **0** | 0.329 | 0.337 | 0.332 | 0.259 | **0** |
| 96,000 Hz | 0.514 | 0.815 s | **0** | 0.328 | 0.331 | 0.331 | 0.274 | **0** |

Each run retained one context and the same three oscillator identities, with zero stops and zero page errors. The first-note checks also pass. Browser suspension and refusal are simulated by calling or replacing `suspend()` on the page's context. To reproduce a click made before the power control has seen a browser suspension, the check briefly withholds the context's state events from the page.

### Review corrections to the power lifecycle

Independent review found that power-off intent was recorded before suspension was known to have worked, and only a later power-on cleared it. If the browser had already suspended audio and later resumed it, or if `suspend()` was refused, the instrument kept running while shown as on, and every release was cut to zero.

`useInstrumentPower` now owns explicit transitions. Each one settles from the context's actual state and the latest request:

- **Refused power-off:** if audio is still running, the intent is cleared; the instrument stays on and ready, and releases ramp normally.
- **Already suspended:** power-off still asks the context to suspend and shows the instrument as off. If the browser resumes audio anyway, it is suspended again; if that is refused, the instrument returns to a consistent on state.
- **Superseded:** only the latest request may settle the intent. A late suspension overtaken by power-on is resumed.
- **Refused power-on:** the instrument stays off and can be retried.
- **Power control:** it follows the context's state events rather than the last React render. Browser-only suspension therefore shows as off, but sends no power-off intent and does not change readiness, note ownership or a release in progress.

Nine added regression cases cover these paths; eight failed on `02dbddc` before the correction. Removing the refusal handling, the re-suspension, the latest-request check or the late-suspension resume each fails at least one of them. Held notes and the graph event snapshot are preserved across both failure scenarios. A tail released before a refused power-off is still discarded.

These checks measure native VCA scheduling through the real application power/input path. Oscillator/noise inputs and effects are disabled in the production calibration patch; the DC source and analyser are test instrumentation, not production nodes. They do **not** verify filter/effects timbre, stored delay/reverb buffers, audible clicks/listening, physical MIDI/microphone, Firefox/Safari, genuine OS interruption recovery or memory/GC behavior. The recording model still does not render samples or simulate audio-thread interleaving. All remaining stabilization findings and roadmap work remain out of scope.

## Pitch-composition test foundation (after PR #20)

Baseline is latest main `2af4f41`, merging PR #20. Branch: `test/pitch-modulation-foundation`. This PR changes **tests, test infrastructure, characterization scripts and documentation only**. No production files, musical behavior or Phase 6 DSP are changed. The following approved architecture supersedes the earlier separate pitch/modulation workaround proposals: independent frequency/glide ownership; intrinsic detune for bend; three persistent ConstantSource/Gain modulation lanes; and an explicit live-tuning path. A production implementation remains a subsequent PR after independent review and the clipping decision below.

### Recording model and graph ownership contracts

`RecordingControlSignals` evaluates only mono ConstantSource/Gain control paths and sums their outputs with an AudioParam's **intrinsic** schedule. `param.at(time)` and the separately render-published `.value` remain intrinsic; `computed(param, time)` includes connected signals, and `effectivePitch` combines computed frequency and computed detune. Reads never publish a new getter value. Holding/cancelling bend automation cannot erase a connected modulation input. Duplicate connections sum once, targeted disconnection preserves unrelated edges, and foreign/unregistered endpoints are rejected. Node-to-param connect returns no value; node-to-node chaining remains available.

Voice oscillators (`oscillators` / `running`) and control sources (`controlSources` / `runningControls`) have separate allocation/lifetime records and native single-use start constraints. The intended voice graph has **three of each**, plus one persistent depth gain per lane. Controls have the same graph lifetime as the voices, not the context's entire lifetime. The strengthened #3 contract requires three control sources, flat gain allocations and connection events over 100 notes/control edits, and no live sources or detune-input edges after voice teardown. The existing voice/gain/connection stability and note ownership assertions are retained.

Ten ordinary helper cases cover control-source lifetime, intrinsic versus effective values, multiple/signed inputs, gain-parameter modulation, duplicate/targeted edges, explicit unsupported paths, separate three-voice/three-control counts, an unsmoothed depth step, and scheduled-zero initialization versus a stale default getter. All existing invalid-value/time rejection and oscillator single-use tests remain.

This is deliberately not a Web Audio renderer. It does not model waveforms, multichannel mixing, arbitrary node types, nominal AudioParam clipping, feedback, port/index overloads, future source start/stop scheduling or onended dispatch. Unsupported control paths throw. ConstantSource start/stop support immediate graph lifetime only. Querying a past time evaluates the **current** schedules and topology, not historical audio or previously removed connections. Arithmetic remains double precision; native comparisons bound Float32 differences. Earlier chronological set/linear/hold/cancel limitations, render publication and suspension semantics remain unchanged.

### Strengthened acceptance contracts

Effective-pitch helpers now include connected controls. Assertions formerly reading intrinsic detune for modulation read the computed contribution instead; numerical pitch targets, 3 ms bend smoothing, mapped glide deadlines and envelope assertions are unchanged.

- **#9 live tuning:** both original knob cases now require the one-semitone change to sound before any wheel event, then retain the original assertion that a wheel step adds only four cents. Removing the wheel frequency effect while leaving tuning deferred cannot pass.
- **Eight additional #9 cases:** master/oscillator tuning, positive/negative semitones, edits 500 ms into a two-second glide or only **1 ms before its deadline**. A steady-note reference receives the same gesture. Exact original glide progress is checked after tuning settles, at the original deadline and immediately afterward, without prescribing which parameter carries tuning or a particular interpolation curve throughout the initial transition. A frequency implementation may split its short bridge at the glide deadline; the tuning transition cannot extend the underlying glide. There is no initial pitch discontinuity or gate/topology change. Live tuning settles within the existing 3 ms pitch-transition window in these contracts.
- **Additional #2 case:** nonzero modulation plus a positive bend interrupted after 1 ms by negative bend, then centering and modulation removal. It requires effective-value continuity, the continuing glide and its original endpoint.
- **Eight further #9 cases, added after independent review:** four live edits and four interrupted edits, one each for master tuning and every oscillator's own frequency knob. All three voices are measured and every knob starts at a different value, so a voice that ignores its knob, follows another or applies one twice is rejected. An edit interrupted after 1 ms must continue from the sounding pitch and settle within 3 ms, on a steady note and during a glide whose original deadline still holds.
- **#3 now measures all three voices** at every step of the depth sweep, not only oscillator 1.
- **Additional #3 case:** a time-varying, positive-offset signal exposes blanking and frozen/reset source phase without mistaking a natural zero crossing for a bug. The explicit 16 ms source-sampling cadence bounds sample age; it is not added timing tolerance or new smoothing.

All 12 original expected failures remain, including the six unrelated cases. Eighteen added cases describe the same three confirmed finding groups, not new defect categories. There are now **30 expected failures**, each with an ordinary integrity companion. `VOICE_AUDIT_RED=1` fails exactly 30 times at designated `ConfirmedDefect` assertions, while all 76 ordinary/integrity cases in that file pass. Two ordinary fine-offset cases additionally preserve the existing +2/−1-cent voice offsets through bend/modulation edits and subsequent notes. No production fix is included. Once this architecture lands, its 24 targeted expected-failure cases can become ordinary; six unrelated cases must remain expected failures.

Thirteen more ordinary cases pin behavior that is correct today and that a pitch fix could break:

- **Tuning is applied exactly once (12 cases).** Preset tuning on the first and next note, whether set before the voices mount or while idle; then notes after a held edit, after a released edit and through a glide. Each runs for master tuning and for every oscillator's own knob.
- **Modulation reaches all three voices (1 case)** at full, half and zero depth, across a new note, without moving any voice's tuning. Counting three control sources alone would accept sources that are never connected.

### Modulation-depth discontinuities and musical implications

The existing depth law is `150 * (wheel / 100)^2` cents. Current modulation uses unsmoothed set events at a 16 ms sampling cadence. Registration cleanup adds the defect: a 100%→90% edit first resets 150 cents to zero, then eventually applies 121.5 cents. Rapid edits can keep suppressing the signal.

The native control fixture characterizes direct GainNode depth updates separately from that bug. With a constant unit raw signal and an unchanged +100-cent intrinsic bend, the same edit produces **250→221.5 cents**, a **−28.5-cent step** at all three sample rates. The raw signal and bend remain untouched. Thus persistent routing removes forced-zero gaps but does not inherently smooth depth changes. During vibrato, the pitch step is scaled by the instantaneous raw signal; phase remains continuous, while instantaneous pitch and phase slope can change. This is not proof of an audible amplitude click.

No new smoothing behavior is implemented or approved by these tests. The native ramp fixture is explicitly an oracle comparison, not a proposed musical policy. Adding a depth ramp later changes transient depth/response and must be documented rather than silently used to make discontinuity checks pass. The functional contracts require continued modulation, correct settled depth and source phase; they do not require every naturally oscillating modulation sample to be nonzero.

### Frequency-clamp characterization and pending product decision

Repository history shows `frequencyUtils.ts` unchanged since first commit `46f09bd`. Its comment documents a 20–22,050 Hz clamp, but neither the roadmap, control descriptions nor the inspected history supplies a musical rationale. Inspection establishes this order:

1. Clamp master/oscillator tuning controls to ±12 semitones and pitch wheel to 0–100.
2. Multiply note frequency by master tuning, oscillator tuning, fine offset and bend.
3. Clamp that combined value to **20–22,050 Hz**, independent of AudioContext sample rate.
4. Apply the existing footage multiplier in the base oscillator.
5. Apply modulation through detune afterward.

*Historical, before the implementation below: the helper and its seven tests have since been removed.* Seven ordinary tests and the browser characterization record the helper's endpoints without choosing a successor. **They cover `calculateFrequency` only**, and keep passing if a fix applies bend or tuning after the clamp. Six voice-level cases in `voicePitch.test.ts` therefore record what actually sounds: C0 stays at 10 Hz and G9 tuned up an octave stays at 11,025 Hz at the 8-foot mapping, at wheel 0, 50 and 100. A fix that changes the order fails those cases by design, so the change cannot ship unnoticed. They describe today's behavior, not an approved policy: once the decision below is made, update them with it. Whether live tuning at a saturated pitch is clamped is part of the same decision. For C0, wheel 0/50/100 all yield 20 Hz before footage and 10 Hz at the current 8-foot mapping. Applying independent −200-cent bend after the same unbent clamp would instead yield **8.908987 Hz** at that footage. At the upper bound, the requested pre-native 4-foot target is **44,100 Hz**, above Nyquist at 44.1/48 kHz but below Nyquist at 96 kHz. These are calculated targets, not claims about native rendered fundamentals. This demonstrates that the helper is not an effective sample-rate-dependent output limiter.

**Assessment:** the evidence is consistent with a legacy defensive guard, not an established musical specification; original author intent cannot be proven. Do not silently delete it or claim its audible consequences are irrelevant.

**Decision required before production changes at this boundary:** preserve legacy clipping of bend before footage (requiring compatibility handling at saturated pitches), or keep the unbent base-frequency guard and allow the independent bend to operate afterward. The latter matches the approved separation and is the recommendation, but changes capped-note behavior and is **not yet approved**. Removing the guard entirely or introducing a new Nyquist policy would be additional scope. The voice-level cases retain the existing behavior until an explicit decision updates them. Footage multipliers and Phase 6 DSP remain untouched.

### Native characterization

Chrome for Testing **143.0.7499.4**, headless macOS, requested and actual **44.1, 48 and 96 kHz**:

- **15 sample-by-sample OfflineAudioContext comparisons** passed for five summed-control cases per rate: an unsmoothed depth step, an explicitly scheduled depth ramp, interrupted intrinsic automation with an input, multiple inputs and sample-held raw modulation. Maximum observed error **1.2664 × 10⁻⁵** is inside the stated Float32 operation bound; the depth step was exactly −28.5 at every rate. Native getters remained intrinsic even while rendered control output included their connected inputs.
- The proposed-topology fixture used instrumented native creation/start/connection counters: three voice oscillators, three control sources, three depth gains, three starts of each source type and nine connections. Counts stayed flat over 100 parameter/note edits. All six sources received terminal stop calls and every recorded edge was disconnected. This is a **test assembly of the approved architecture**, omitting production mixer/VCA and voice output gains, not a claim that current production already contains its control lanes or a memory-profiling result.
- Actual unchanged factory/manager hooks, using oscillator 1 only, independently reproduced modulation suppression and both tuning defects at every rate. An effective-control DC probe mirrors the actual detune input edges and intrinsic automation; rendered triangle-wave pitch provides separate output evidence. The probe is test instrumentation, excluded from voice/control allocation budgets. Nonzero modulation is established before edits and again at the final depth. A one-semitone knob edit leaves the sounding note near 220 Hz; the subsequent four-cent wheel gesture jumps approximately **104 cents**. Control getters alone are not used as evidence of effective pitch.

- **Dropout detection** reads every rendered control sample across the depth gesture. The first version polled about 32 times and missed a deliberate 4 ms dropout at 96 kHz; the contiguous window catches it at all three rates. Anything below 54 cents, the lowest requested depth, counts as a dropout. That does not require or forbid depth smoothing.
- **Live tuning during a glide** is measured natively: a one-second glide, edited about 0.3 s in, by plus or minus one semitone with both knobs. The glide is verified before the edit, then pitch is compared during the remainder and just after the original deadline. On current production both are 100 cents off at every rate. On the correct prototypes the largest observed error during the glide was 1.5 cents, against a bound of about 17–21 cents that covers audio-clock uncertainty; after the deadline the bound is under 1 cent.
- **The next note** after the knob and wheel edits must rise by exactly its own interval plus one application of each edit.

The new driver retains diagnostic mode and a strict `--verify` mode. Diagnostics exit 0 after healthy fixture/model checks while reporting defects; strict mode exited **1** on current production. The same strict driver exited **0** at all three rates against two temporary correct prototypes (detune-owned and frequency-owned tuning), including connected modulation inputs. It exited **1** against a 4 ms dropout, tuning applied twice, missing live tuning, a glide restarted by a tuning edit, and disconnected modulation. All of these exist only in scratch and are not production patches. The setup check now waits, bounded, for the first modulation tick: a fixed delay failed once when three browsers ran at the same time. Initial scratch-server attempts were discarded after a port mismatch and Vite dependency reload; the reported run completed after warm-up. The existing native architecture audit also completed its glide trajectory/deadline reproduction at all three rates and all 18 intrinsic scheduling comparisons. Its assertions are unchanged; both drivers now match React/renderer imports to the hooks' Vite dependency version to avoid a second React identity after dependency optimization.

```sh
# Vite at 5173; isolated Chromium CDP on 9224; all live output uses a zero-gain sink.
node scripts/pitch-controls-characterization.mjs /tmp/pitch-characterization.json
node scripts/pitch-controls-characterization.mjs /tmp/pitch-strict.json --verify
node scripts/voice-architecture-audit.mjs /tmp/voice-characterization.json

# Temporary scratch copies only; reports/logs remain in the printed scratch directory.
python3 scripts/pitch-foundation-mutations.py
```

`VOICE_APP_URL` and `VOICE_BROWSER_URL` retain the existing endpoint overrides. Native sample/model comparison does not establish general Web Audio conformance. No listening, Firefox/Safari, physical MIDI/microphone, genuine OS interruptions, effects/DSP correctness or memory/GC validation is claimed. A real application implementation still needs production-page control gestures and hardware/listening checks; this PR supplies its test foundation.

### Alternative implementations and incomplete fixes

The committed scratch runner copies the repository into a temporary directory, applies prototypes there and verifies expected outcomes. Repository production files remain untouched. All **79 selected ordinary acceptance/integrity/pitch cases** pass for each of four alternatives: tuning carried in intrinsic detune; modulation depth in the ConstantSource offset with raw signal in gain; frequency-owned live tuning using a short linear-Hz bridge split at the original glide deadline; and detune-owned tuning that keeps today's clamp order. The last also passes the six voice-level clamp cases, so the contracts can be met under either clipping order. These are behavioral test probes, not complete production patches, clamp-policy approval or evidence that all unrelated findings are fixed.

| Rejected at its intended assertion | Failures |
| --- | --- |
| Missing live tuning | 28 |
| Live tuning that retunes to the destination and destroys the glide | 35 |
| A 4 ms modulation dropout | 4 |
| The original wheel frequency writer | 22 |
| A frozen modulation phase | 1 |
| A bridge that lets tuning postpone glide completion | 4 |
| Tuning applied twice on each note | 17 |
| Live tuning lost on the next note | 21 |
| Preset tuning ignored on the first note | 20 |
| Live tuning on oscillator 1 only | 6 |
| An interrupted tuning edit that jumps | 4 |
| Modulation lanes 2 and 3 never connected | 2 |
| Modulation depth updated on oscillator 1 only | 2 |

The last seven were found in independent review; the earlier version of this suite accepted them. Separately, the detune-owned and frequency-owned prototypes each fail five of the six voice-level clamp cases, confirming that a changed clipping order is reported. A deliberately broken setup is rejected with `it.fails` enabled, by both the inverted test and its ordinary integrity companion. The runner exits unsuccessfully if acceptance results change or a mutation misses its designated assertion.

### Preparation quality gate

The complete gate passed: **696 tests / 61 files, comprising 666 ordinary passes and 30 verified expected failures**. This adds **74 cases**: ten model helpers, seven helper-level and six voice-level clamp characterizations, two fine-offset composition cases, twelve single-application tuning cases, one all-voice modulation case, and eighteen behavioral regressions plus their eighteen integrity companions. The +2/−1-cent voice offsets remain covered through modulation disable, bend centering and subsequent notes. ESLint, Stylelint, application/test TypeScript checks, byte-for-byte filter rebuild, 37 filter runtime checks, production build/distribution/source/notices validation and six audio/offline asset checks passed. One earlier loaded run exposed the existing RockerSwitch focus test's requestAnimationFrame race; it passed unchanged in isolation and in the complete rerun. A mistaken 96 kHz expectation in the new characterization was corrected: 44,100 Hz is below that rate's Nyquist. No production or existing assertion was altered to resolve either issue.


## Pitch composition implementation (after PR #21)

Baseline: clean latest main **`445df12`**, merging PR #21. Branch: `refactor/pitch-modulation-composition`. The baseline complete gate passed **696 tests / 61 files**, including 30 guarded expected failures. This production PR resolves **#2, #3 and #9**, and completes the original Phase 5 pitch/modulation composition item (#7 #24). The earlier clipping decision and lack of depth smoothing in the preparation section are historical: the two policies in the decision table above are now explicitly approved.

### Signal and scheduling ownership

- **Frequency:** `VoiceFrequency` is the sole owner of each oscillator's intrinsic frequency schedule. It retains a note's linear-Hz transition and original deadline separately from its tuning ratio. Master tuning, the voice's frequency knob and the existing +2/−1/0-cent offsets form one tuning ratio, applied exactly once. Note attacks supply unbent note Hz. The former `calculateFrequency` helper had no remaining production caller and was removed. First-note 5 ms smoothing, subsequent-note 3 ms smoothing and the mapped glide duration are retained.
- **Live tuning:** edits start at the owner's actually scheduled output, including an interrupted short bridge, rather than a potentially stale native getter or the ideal product of two ramps. A short linear-Hz bridge reaches the retuned trajectory in 3 ms; scheduling splits at both the tuning and original note deadlines. An edit less than 3 ms before glide completion cannot postpone the note deadline; its tuning transition can finish afterward. Tuning changes while a note is attacking, sustaining or releasing do not touch its gate. Bounded source/destination notes retain their progress too: a saturated destination cannot pull an edit straight to the ceiling, and tuning a held floor note cannot escape the floor guard. Finite note frequencies are retained separately from their bounded endpoints for later edits.
- **Bend:** intrinsic `oscillator.detune` belongs exclusively to bend. The wheel maps to ±200 cents and uses the existing interruptible 3 ms `LinearAutomation` ramp. It never writes frequency. Native `cancelAndHoldAtTime` and the existing chronological set/linear compatibility fallback both hold the owned scheduled value, not `.value`.
- **Modulation:** each voice has one persistent `ConstantSourceNode → GainNode → oscillator.detune` lane. The constant holds the raw modulation sample, and the gain carries depth in cents. The raw source and depth gain are both initialized through `.value = 0` before connection/start, preventing the native default 1 from leaking. Connected control output adds to intrinsic bend; neither writer cancels the other's automation. Effective pitch is `computedFrequency × 2^(computedDetune / 1200)`, including connected inputs, not either getter alone.
- **Sampling:** the existing 16 ms main-thread sample-and-hold and separate per-lane modulation/noise calls remain. The timers stay registered when depth is zero, but **take no samples** while oscillator modulation is off or its depth is zero, including during the 3 ms fade-out. The signal is stateful and shared with filter modulation, so extra calls would advance its pink-noise filter and filter-envelope follower. The raw value is therefore held through the fade. On enabling from settled zero, each lane takes one fresh sample while its gain is still exactly zero, then fades in; otherwise the value held from before the silence would sound until the next callback and then step. Reversing an unfinished fade keeps the held value and takes no extra sample. Ordinary nonzero depth edits never sample, restart the timer or reset phase. Timer callbacks skip suspended contexts. This is not audio-rate modulation generation and does not remove main-thread scheduling jitter.
- **Lifetime:** the initialized graph has three voice oscillators, three modulation control sources and three depth gains. Notes and controls only schedule parameters. Registration is tied to the same context/mixer graph lifetime as its voice, independent of wheel/enable state. Every source starts once; idempotent cleanup cancels all three timers, stops/disconnects controls and disconnects gains. Context replacement, same-context mixer replacement, StrictMode replay, stale callbacks and partial lane initialization are covered. Explicit power cycles reuse the graph. Source-specific note ownership, envelope and power implementations are unchanged.

There is no architectural deviation from the approved direction. Short bridges use linear automation rather than introducing a new modulation generator, worklet, timer or per-note node. No footage multiplier, OSC3 activation/drone, filter, input ownership/readiness, URL volume or DSP fix is included.

### Approved bounds and depth response

The independent **tuned base-frequency** floor remains **20 Hz**, before the unchanged footage multiplier `r`. Its ceiling is:

```text
min(22,050 Hz, sampleRate / (2 × r × 2^(351 / 1200)))
```

The 351-cent reservation covers ±200-cent bend plus ±150-cent modulation and a one-cent numerical margin. After footage and maximum positive combined detune, the computed fundamental is at most `Nyquist / 2^(1 / 1200)`. Raw modulation is finite and bounded to ±1; depth is bounded by the existing squared-wheel law `150 × (wheel / 100)^2`. The reservation is constant across gestures, so the wheel does not move the frequency ceiling or interrupt a glide. This safeguards effective fundamental frequency, **not** an alias-free waveform/harmonic/sideband or Phase 6 DSP guarantee.

Master/oscillator tuning retain their ±12-semitone bounds. Non-finite tuning falls back to neutral, non-finite note Hz to 440 Hz, non-finite wheel to center/zero, and non-finite raw modulation to zero. Internal fine tuning is finitely bounded to ±1,200 cents (the application still uses only +2/−1/0). Invalid transition durations or nonpositive/non-finite direct tuning ratios are rejected before automation is altered.

These approved changes intentionally differ at extreme pitches. The old helper clamped *bend-inclusive* frequency to 20–22,050 Hz before footage. The frequency owner now clamps unbent, tuned frequency with context/footage-dependent headroom. At the retained 8-foot factor 0.5, C0 is 10 Hz at center and **10 × 2^(±200/1200)** under full bend, rather than staying 10 Hz for either wheel extreme. At a base-only upper cap it is **11,025 × 2^(±200/1200)**; higher footage/sample-rate limits can lower the base ceiling further. The six voice-level characterization cases were updated for this policy; the seven helper-only cases were removed with the unused helper; footage mappings are unchanged. Three additional tests preserve bounded glide progress/deadline and the held floor through live tuning. All six footage mappings and all three sample rates also check the combined maximum.

Depth edits, including enable and disable, now have an approved **3 ms linear** response instead of an unsmoothed step or registration-induced zero gap. At unit raw signal, 150→37.5 cents passes 112.5 after 1 ms and 75 after 2 ms. Interrupting then disabling continues from the current depth and reaches **exact zero** 3 ms later. This briefly interpolates vibrato depth, adding up to 3 ms of response relative to an instantaneous edit; it does not change the raw signal's phase or 16 ms sample-and-hold behavior. Existing modulation-removal assertions retain their final pitch targets and now check that approved transition explicitly or wait exactly 3 ms. Bend's timing and numerical targets are unchanged. No arbitrary timing tolerance was added to recording-model contracts.

### Idle sampling correction

Independent review of the first version (`8a38562`) found that its samplers also ran while oscillator modulation was inactive. Compared with main this changed two sounds: filter modulation driven by pink noise became less smooth (3.9 instead of 0.9 noise draws per callback; adjacent-value correlation 0.639 instead of 0.832), and raising the wheel into a held note with the filter-envelope source gave a constant −90 cents instead of starting at the envelope's peak and decaying. Skipping idle samples restores 0.9 draws and 0.832, and the decay from +150 towards −90 cents.

One small difference from main remains: main took its first sample up to 16 ms after enabling, at a newly started timer's first callback. The fresh sample above is taken at the edit, so the envelope contour starts up to one callback earlier.

### Regression and quality results

The **24** expected failures for #2/#3/#9 are ordinary passing tests; their redundant expected-failure integrity companions were removed. The six unrelated expected failures and their companions remain. In `VOICE_AUDIT_RED=1` mode, exactly those six fail at designated `ConfirmedDefect` assertions: two stale OSC3 activation pitches, overlapping/first-note filter tracking, native non-finite URL gain escaping an effect, and lost pre-ready MIDI ownership. The 96 remaining audit tests pass in that red run. None fails because of a broken fixture or an unrelated exception.

**47 new ordinary cases** cover all four tuning controls during attack/sustain/release and descending/near-deadline glide, native/fallback interrupted depth/tuning/bend, independent samples/callback counts, every footage/sample-rate bound, non-finite inputs, source lifetimes, StrictMode, context and same-context graph replacement, partial initialization cleanup, and clipped glide/floor behavior. Eight of them came with the correction: filter-only pink-noise draws with modulation off and at zero wheel, the exact held-envelope contour, fade-out/re-enable continuity by switch and wheel, fade reversal and unchanged sampler phase, a simultaneous source change and enable, and live tuning after an interrupted glide. The context-replacement case now also checks the replacement graph's tuning, bend and modulation on all three voices. Existing first/subsequent-note preset tuning, all-voice effective-pitch, ascending glide, input ownership, short presses, first attack and power regressions are retained.

The complete gate passes **712 tests / 62 files: 706 ordinary passes and six guarded expected failures**. ESLint, Stylelint, application/test TypeScript, byte-for-byte filter rebuild, 37 filter runtime checks, production build and filter distribution/source/notices validation, and six audio/offline asset checks pass. Configuration TypeScript remains the preexisting Phase 9 item, outside this gate.

The scratch mutation runner accepts the current implementation and rejects incomplete fixes at their named assertions: missing live tuning, bend restarting glide, double tuning, tuning lost on later notes, oscillator-1-only tuning, interrupted tuning jumps, postponed glide completion, instantaneous depth, a 4 ms dropout, frozen raw phase, missing lanes, oscillator-1-only depth, missing Nyquist headroom, stale registration, stale-getter holding, sampling idle lanes, a stale sample on enable, resampling during a fade reversal or depth edit, late or missing signal wiring, bend or tuning lost on a replacement graph, and an interrupted glide losing its origin (**24** in total). PR #21's valid alternative implementation experiments remain recorded above and in its history; production-specific mutation anchors have been updated for the approved API and depth policy. Scratch files are never production changes.


### Native validation of the implementation

Chrome for Testing **143.0.7499.4**, headless macOS. Every requested **44,100 / 48,000 / 96,000 Hz** context reported that actual rate. Destination output was muted through a test-only zero-gain sink; system volume/mute were unchanged. All verification commands below exited **0** on the final implementation:

- **Production factory/manager hooks, each of the three voices:** `pitch-controls-characterization.mjs --voice=1|2|3 --verify` reports no finding #3/#9 defect at any rate. Rendered triangle-wave output and a separate effective-detune DC probe establish nonzero modulation, no suppressed frames throughout repeated depth edits, a live semitone change followed by only a four-cent wheel contribution, and correct subsequent notes. Positive/negative live tuning during a one-second glide retains its trajectory and deadline. Across the three voices, the maximum measured during-glide error was **1.764 cents**, within the clock-derived 18–22-cent bound; after the deadline it was **0.000947 cents**, within the under-one-cent sample bound. Effective high and low pitch limits were also measured in rendered oscillator audio, with full +350-cent combined detune at the reserved ceiling and independent −200-cent bend at the floor.
- **Native scheduling:** the same driver retains 15 sample-by-sample summed-control/oracle comparisons (maximum error **1.2664 × 10⁻⁵**) and adds **24** direct native checks of the production `LinearAutomation`/`VoiceFrequency` owners. They cover interrupted bend/depth, tuning interrupted less than 3 ms apart, and ±100-cent tuning less than 3 ms before the original deadline, with native hold and compatibility fallback at all rates. Offline rendering is suspended at render-quantum boundaries to make those edits deterministic. Every rendered frame matches the independently calculated piecewise-linear targets within the stated Float32 bound (maximum observed owner error **3.9899 × 10⁻⁵**). These are rendered control signals, separate from the oscillator-audio measurements.
- **Fade-out and re-enable:** the same driver runs the production manager on an offline render that pauses at chosen render quanta, so its real 16 ms callbacks fire inside a fade at every rate, with native hold and the compatibility fallback. No sample is taken in the fade or silence, one is taken on enabling, and none on reversal. The largest sample-to-sample change is the 3 ms ramp's own slope (1.1338, 1.0417 and 0.5208 cents at 44.1, 48 and 96 kHz), and disabled output is exactly zero. In scratch copies, sampling idle lanes, keeping the stale sample on enable and resampling mid-fade each exit **1** with a 300-cent step.
- **Topology/teardown:** instrumented native hooks retain three voices and three controls with flat node/connection/start/stop counts over 100 notes/control edits; all six sources and their edges retire on unmount. The separate small graph-budget fixture is still identified as test assembly, not the whole application. `voice-browser.check.mjs` additionally passes **42 rendered pitch checks** and six native/fallback schedule renders. StrictMode replays two graph generations: six voice/control starts across both generations, matched terminal stops, zero live sources and zero remaining edges.
- **Existing architecture driver:** `voice-architecture-audit.mjs --verify` passes the first-note, glide/bend, moving-wheel and explicit-power-tail checks at every rate, plus its 18 native intrinsic-model comparisons. Its separate native invalid-parameter rejection remains reproduced and excluded from the resolved-findings verdict; URL handling is deliberately still unfixed.
- **Full application, all three voices:** `voice-app.check.mjs --rate=…` passes **30 pitch measurements per rate (90 total)**, each asserting both the app-owned oscillator before filter/effects and the final application output. Controls exercise both knob types, positive/negative/center bend, combined bend/constant held-filter-EG modulation, depth changes/disable and subsequent notes, including the existing fine offsets. This is the actual Vite-served application/graph, with store-driven control edits and DOM pointer/QWERTY/power events, not only a factory harness and not a compiled-build pitch-gesture test. Noise-on idle/release silence, 100 rapid pointer notes, QWERTY release and reuse of three voice/three control sources on power cycling remain checked.
- **Compiled production application:** `first-note-startup.check.mjs --verify-power-tail` uses the built page, actual power button/pointer path and real VCA with DC calibration. First gain is exactly zero at every rate, early RMS rises into later RMS, discarded release tails measure **zero** after power-on, held notes remain nonzero, and browser-only suspension/refused/superseded power paths remain correct. Every run has three voice starts, three modulation-control starts and zero stops through power cycles. The separate DC calibration source is excluded from those graph counts.

| Actual rate | Full-app source max pitch error (cents) | Full-app final-output max pitch error (cents) | Compiled first-note early → later RMS | Released tail after power-on RMS |
| --- | --- | --- | --- | --- |
| 44,100 Hz | 0.000217 | 0.012199 | 0.05375 → 0.28824 | 0 |
| 48,000 Hz | 0.000222 | 0.011528 | 0.05246 → 0.28945 | 0 |
| 96,000 Hz | 0.000215 | 0.001862 | 0.05853 → 0.29252 | 0 |

Pitch bounds come from the analyser's sample span; glide comparisons additionally account for the measured audio clock/base latency. No assertion target was loosened. A preliminary full-app run started its analyser window before React committed a control edit, retaining old-pitch samples even though native parameters later reached their correct target. The driver now fences commits and waits a complete window after the 3 ms transition, existing 16 ms sampler, base latency and one render quantum. The earlier next-note fixture also needed the committed keyboard callback after changing glide mode. Those were validation-driver races, not production fixes or permission to extend the pitch smoothing contract.

```sh
# Isolated CDP browser on 9231; Vite on 5181, compiled preview on 4181.
# Use each --voice=1, 2, 3; each --rate=44100, 48000, 96000 respectively.
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/pitch-controls-characterization.mjs /tmp/composition-pitch.json --voice=1 --verify
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/voice-browser.check.mjs /tmp/composition-voice.json
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/voice-architecture-audit.mjs /tmp/composition-audit.json --verify
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/voice-app.check.mjs /tmp/composition-app.json --rate=44100
VOICE_BROWSER_URL=http://127.0.0.1:9231/json VOICE_APP_URL=http://localhost:4181/ node scripts/first-note-startup.check.mjs /tmp/composition-startup.json --verify-power-tail
python3 scripts/pitch-foundation-mutations.py
```

Strict native negative verification also exits **1**, with no fixture exception, for a temporary **4 ms forced-zero depth** mutation served from a separate scratch copy/cache. It detects suppressed rendered frames at all three rates while the tuning/glide/limit checks stay healthy. Diagnostic mode is retained; strict mode rejects any detected suppression rather than requiring every observation to be zero. This mutation is not in repository production code.

### Remaining scope and validation limits

The six unrelated expected failures remain intentional pending their focused stabilization PRs. No remaining Phase 5 or Phase 6 item is implemented incidentally. The recording model still evaluates only the chronological set/linear/hold schedules and mono ConstantSource/Gain paths the app uses; it is not a renderer, full Web Audio specification, audio-thread interleaving simulator or memory profiler. Intrinsic getter publication and connected effective values remain distinct. No model expansion was necessary for this implementation.

Unavailable: Firefox/Safari native execution (including Firefox waveform-update behavior), listening/click/timbre judgment, physical MIDI/microphone, genuine operating-system/interrupted-context recovery, heap/GC profiling and full compiled-build pitch-control gestures. The compiled validation measures startup/power/VCA scheduling with calibration rather than filter/effects fidelity. Full-app pitch measurements use a static filter/effects-disabled deterministic patch, including a constant held filter-EG modulation source; they do not establish general LFO/noise spectral quality or hardware latency. There is no claim of audio-rate modulation, eliminated timer jitter, alias-free DSP, memory reclamation after GC, or resolution of theoretical short-ramp render-thread races. Those remain distinct from the three reproduced regressions resolved here.


## OSC3 held-note activation (after PR #22)

Baseline: clean latest main **`b48adca`**, merging PR #22, on `fix/osc3-held-note-activation`. The complete baseline gate passed **712 tests / 62 files**, including six guarded expected failures. This PR addresses **finding #4 only** under the approved immediate-join policy.

The envelope dispatcher previously skipped OSC3 note updates while keyboard control was off. The factory nevertheless restored its gain immediately on enable, exposing either the startup pitch or an older note. OSC3 now receives the same note/handback events as OSC1 and OSC2 while its mixer gain remains zero. Its existing `VoiceFrequency` owner therefore maintains the appropriate note transition, glide progress/deadline, master/oscillator tuning and footage. Intrinsic bend and the persistent modulation lane continue independently. Enabling keyboard control changes only the existing voice gain: it does not schedule a new note transition, retrigger either envelope, restart modulation, or allocate/connect nodes. No competing active-note state or activation timer is introduced. The modulation source generator reads its existing store-derived inputs rather than this oscillator's native frequency, so following notes while muted does not change its signal generation.

Both original #4 diagnoses are now ordinary tests and require positive gain and the correct effective pitch **at activation**, without the old neutral option to wait for another attack or the former 5 ms post-enable wait. Their redundant integrity companions are removed. Six new ordinary cases cover sustained notes, cross-source pointer/MIDI overlap and last-held handback, with glide both disabled and enabled. They establish nonzero bend plus modulation, different OSC3 footage and oscillator tuning plus master tuning; compare effective pitch across the remaining trajectory and deadline; assert unchanged frequency schedules for all voices, shared envelope schedules, graph events and sampler callback counts; and check final release silence and off-state muting. The two original cases plus three new cases failed at intended stale-pitch/trajectory assertions before production was changed (the other three happened to match the startup pitch). All eight pass with the fix. The final fixtures were also rerun against merged-main production in a temporary scratch copy, reproducing exactly the same five intended pitch failures.

The complete quality gate passes **716 tests / 62 files**, comprising **712 ordinary passes and four guarded expected failures**. ESLint, Stylelint, application/test TypeScript, byte-for-byte filter rebuild, 37 filter runtime checks, production build/distribution/source/notices checks and six audio/offline asset checks pass. `VOICE_AUDIT_RED=1` fails exactly four times at the designated `ConfirmedDefect` assertions: overlapping and first-note filter tracking, invalid URL volume escaping an effect, and early MIDI ownership. The other 102 audit tests pass in red mode. No unrelated expected failure or existing numerical assertion is weakened.

### Native verification

`scripts/voice-browser.check.mjs` now includes **nine targeted rendered-audio activation checks**: sustain, mid-glide MIDI overlap and mid-glide handback at requested and actual **44.1, 48 and 96 kHz**, in isolated headless Chrome for Testing 143.0.7499.4 on macOS. They run the actual factory, modulation manager and envelope/ownership hooks, including StrictMode. OSC3 is metered **after its voice gain**, so a silent implementation cannot pass; OSC1 supplies a simultaneous trajectory reference. The asserted ratio includes distinct footage/tuning and established nonzero intrinsic bend plus connected modulation. Both analyser windows are frozen at the same native suspension boundary for measurement, then resumed. Zero-crossing bounds derive from their sample spans plus the crossing-midpoint difference at the known maximum octave/two-second glide slope. A preliminary run read the analysers across different render blocks under load; freezing removes that measurement race without changing production timing or unit assertions. Scheduling spies reject activation-time envelope/frequency/detune writes, and native counters require unchanged node, connection, start/stop and control-source counts. The existing 42 rendered pitch checks, six native/fallback schedule renders, 100-note allocation check, release and complete teardown checks remain passing. Targeted disconnect bookkeeping now preserves the other recorded edges when removing analyser probes.

```sh
# Vite on 5181, isolated CDP Chromium on 9231; hardware output is muted.
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/voice-browser.check.mjs /tmp/osc3-native.json
# Obsolete since PR #26: no expected failures remain, so this flag has no effect.
# VOICE_AUDIT_RED=1 npx vitest run src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts
```

Native signal verification exits unsuccessfully on assertion/fixture errors. This is rendered hook-graph audio, not full compiled-application control gestures or listening. The recording model does not render waveforms or simulate general audio-thread interleaving; its effective pitch includes intrinsic automation plus connected control signals. Firefox/Safari, audible clicks/timbre, physical MIDI, microphone, OS interruption recovery and memory/GC remain unverified. Main-thread modulation cadence/jitter and all approved frequency bounds are unchanged. The three persistent voice oscillators and three persistent control sources keep their existing lifecycle ownership. OSC3 **drone/free-running mixer behavior remains unimplemented**, as do all other outstanding stabilization findings, footage corrections and DSP/branding work.


## Filter owned-note tracking (after PR #23)

Baseline: clean latest main **`b413021`**, merging PR #23, on `fix/filter-note-tracking`. The complete baseline gate passed **716 tests / 62 files**. This PR fixes audit **#5** together with the related **preexisting first-note** defect; neither is treated as a new DSP finding.

### Cause and implementation

The ownership gate already selects the new note synchronously, but its filter attack previously took no note argument. `useFilterEnvelope` instead closed over the previous render's `activeKeys`-derived tracking offset. A first attack therefore used the no-note offset; overlap and handback could use the old note. Publishing store state alone cannot update a callback captured in the same React render.

`useEnvelopes` now passes the selected note into the existing filter attack; the final release similarly passes the released owner note so batched short presses do not use stale release tracking. `FilterEnvelope` accepts an optional note payload, preserving no-argument callers' existing fallback to rendered state. The unchanged tracking arithmetic is extracted into `calculateKeyboardControlOffset`, shared by the existing reactive `useKeyboardControl` hook and the synchronous envelope calculation. The existing readiness request slot now carries its queued note as well as context. The latest request replaces it; release/context cleanup still clears it. This is an event payload while readiness is pending, not another active-note ledger.

No store publication order, source priority, pitch-composition scheduling or graph lifetime changes. No extra cutoff writer, deferred attack, wall timer or per-note audio node is introduced. Filter contour/peak calculations, attack/decay/sustain/release mapping, retrigger count/policy, the existing 200 ms modulation-mode delay, cancellation and readiness ownership remain. Tracking continues to use the owned **note name** at the existing attack/handover boundary, including while voice pitch glides; bend, footage and master tuning do not redefine the keyboard tracking law. Its existing nonlinear enhancement and 1/3, 2/3 and full switch weights are preserved.

### Regression validation

Both original expected failures (#5 overlap/handback and the preexisting first MIDI note) are now ordinary tests, with their numerical targets unchanged and redundant integrity companions removed. The two unrelated guarded failures remain. New cases:

- **18 ownership/voice integration cases:** pointer/keyboard/MIDI ownership × glide off/on × 1/3, 2/3 or full tracking. They verify first G4, overlapping C5, G4 handback, cross-source A4 priority, non-active owner release and G4 retrigger. The actual MIDI handler is exercised. Nonzero offsets distinguish the intended note from both no-note and previous-note tracking. Existing envelope timing values and retrigger counts are asserted; three voice/three control sources, graph events and final loudness release silence remain intact.
- **Six UI integration cases:** actual QWERTY G4/A4 and pointer events, duplicate keydown, pointer/QWERTY handbacks, plus actual MIDI-handler ownership surviving QWERTY Escape, each with glide off/on. These exercise the real `Keyboard` and ownership gate, not only source labels.
- **Two queued-readiness cases:** the latest explicit C5 request must survive publication of the filter while rendered state still says G4, in both modulation modes. Modulation mode sends nothing through 199 ms and sends the correctly tracked attack at **200 ms**. Existing cancellation/context-replacement tests remain passing.

All **28 targeted cases** (two original plus 26 added) were also run against merged-main production in a temporary scratch copy. All 28 fail at their intended cutoff assertions, without import, fixture or unrelated TypeError/ReferenceError failures. On the fix they all pass. One new analytical A4 expectation uses a double-precision numerical comparison because `log2(noteHz / referenceHz)` differs from the exact semitone fraction by floating-point rounding; no existing numerical target or timing assertion was relaxed.

The complete quality gate passes **740 tests / 63 files: 738 ordinary passes and two guarded expected failures**. ESLint, Stylelint, app/test TypeScript, byte-for-byte filter rebuild, 37 filter runtime checks, production build/distribution/source/notices checks and six audio/offline asset checks pass. `VOICE_AUDIT_RED=1` fails exactly twice at the designated `ConfirmedDefect` assertions for invalid URL volume and lost pre-ready MIDI ownership; all 120 other audit cases pass in that red run.

### Native application verification and boundaries

`scripts/voice-app.check.mjs` instruments outgoing native `MessagePort` filter-envelope messages in the actual Vite-served application, with the real worklet/WASM loaded. At requested and actual **44.1, 48 and 96 kHz**, it checks **16 filter events per rate (48 total)**: QWERTY G4 first, pointer C5 overlap, G4 handback and release; pointer G4 retrigger, QWERTY A4 overlap, G4 handback and release, with glide off/on. Each event requires exactly one immediate attack/release message with the intended owned-note cutoff, including consecutive events before React can commit a new render. Full-tracking targets are G4 **1,727.015950 Hz**, C5 **2,417.658222 Hz**, and A4 **1,985.679964 Hz**, rather than the untracked **503.590591 Hz** base. The original 90 rendered pitch measurements, noise-idle/release silence, rapid notes, QWERTY cleanup and persistent three-voice/three-control power reuse checks remain active.

The driver now waits, bounded, for the application's power button instead of assuming a cold page is ready after a fixed 1.5 seconds. An initial startup attempt raced that DOM readiness; it did not reach the filter assertions. This fixture correction adds no production/input delay or relaxed tracking assertion. Runs use isolated headless Chrome for Testing 143.0.7499.4 on macOS and a zero-gain destination; no system volume/mute change or listening is claimed.

```sh
# Vite on 5181; isolated Chromium CDP on 9231. Repeat for 48000 and 96000.
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/voice-app.check.mjs /tmp/filter-native-44100.json --rate=44100
# Obsolete since PR #26: no expected failures remain, so this flag has no effect.
# VOICE_AUDIT_RED=1 npx vitest run src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts
```

**Validation limit:** the filter result is the correct note-specific envelope request at the native worklet message boundary, not proof that the current WASM produces the intended envelope/cutoff trajectory. Known Phase 6 envelope lifecycle and competing cutoff-writer behavior can ignore/overwrite controls; resonance, spectral tracking, rendered filter attack/release shape and sample-rate accuracy are not certified here. The separate rendered pitch/silence checks do not establish filter DSP fidelity. `useFilterParameters` remains its existing reactive parameter writer; this PR neither adds a writer nor fixes Phase 6 ownership. No worklet, WASM, 200 ms policy, sample-rate correction, OSC3 drone, MIDI readiness, URL or branding code is changed. Physical MIDI/microphone, Firefox/Safari, compiled-build filter gestures, listening/click/timbre judgment, OS interruptions and memory/GC remain unverified. The recording model supplies schedule/topology assertions, not rendered filter audio.

### Test gaps recorded by the independent review of PR #24

**Historical gaps, reconciled by the [Phase 5 closing audit](reviews/phase-5-closing-audit.md#pr-24-gaps-under-current-cutoff-ownership).** PR #29 supersedes React release-target authority; current effective-cutoff/release behavior is tested in WASM. Original review observations follow unchanged.

Production behavior was correct in every case; these are missing assertions, deferred and **not implemented here**. Each was found by a wrong implementation that passed the complete suite.

1. **Release cutoff (medium):** no unit test asserts the release message's `targetCutoff`. Ignoring the released note, or sending an untracked cutoff, is caught only by the native `voice-app.check.mjs`.
2. **Tracking law (medium):** unit cases use only G4, A4 and C5. Untracked low notes, a wrong sign below C4, a missing boost beyond one octave and unparsed sharps all pass. A table with F#2, C4, C#4 and C6 would cover them.
3. **Extra cutoff writer (low):** nothing rejects an additional `parameter-update` cutoff message on attack.
4. **No-note fallback (low):** the rendered-state fallback for callers that pass no note is untested.

**Intermittent native measurement:** the OSC3 handback activation check in `voice-browser.check.mjs` sometimes exceeds its bound (by up to about 3.7 cents, seen at 44.1 and 48 kHz). During that review it failed in 1 of 8 runs on `b413021` and 2 of 4 on PR #24, with the script identical in both. The cause is not established. It passed in the single run made for the #8 work below, which does not show it is fixed.

## MIDI held before readiness (after PR #24)

Baseline: clean latest main **`962e2c6`**, merging PR #24, on `fix/midi-readiness-handoff`. The baseline passed **740 tests / 63 files**. This PR addresses **finding #8 only**, under the approved policy: keep ownership during initialization and sound the owned note when the instrument becomes ready.

### Cause and implementation

The gate in `useEnvelopes` already recorded MIDI notes before a context existed, and already replayed the owned note once the core nodes arrived. But it cleared its ledger whenever `audioContext` changed, including the change from no context to the first one. The note was forgotten just before the replay looked for it.

The following describes the readiness fix and the first review corrections at `fe41b25`. The later generation/registration implementation below supersedes its lifecycle assumptions.

- **Only a real context ends its notes.** The ledger is cleared when an actual context is replaced or closed, not when the first one arrives. Replacement remains the separate invalidation boundary approved earlier.
- **Ownership no longer depends on graph activation.** A new graph is committed by React slightly before the effect that activates it. On-screen key input in that window was refused: a press was lost, and a release was ignored, so the replay could then sound a note nobody was holding. Notes are now recorded for any graph that is not retired. Sounding still requires an active graph, so the window cannot cause a double attack, and stale callbacks from a retired graph still change nothing.

The existing replay effect, ordered source ledger, filter readiness slot, pitch owners and envelopes are otherwise unchanged. There is no new ledger, queue, timer, delay, node or graph rebuild.

### Corrections after independent review of `6c3e13e`

Both findings were reproduced as failing tests before the fixes.

- **Replacement race.** When one live context replaced another, the old context's clear ran in a passive effect, slightly after the commit. A pointer or MIDI note accepted in between was erased and never sounded. **Historical attempt at `fe41b25`:** the clear was moved into layout cleanup. The claim that no input can run during a commit was incorrect: synchronous native callbacks and descendant cleanup can run before ancestor cleanup. This attempt is superseded by the explicit ownership generations below. The application does not replace a live context today; this makes the boundary correct rather than fixing an observed symptom.
- **Notes orphaned by a disconnected MIDI input.** All inputs shared one `midi` source, so a lost device's notes could not be identified. Each input now owns its notes as `midi:<input id>` in the same ledger. When Web MIDI reports an input as disconnected, its held keys are released through the ordinary `noteOff`, oldest first. Only its newest note can be active, so there is at most one handback or release, and never one through another lost note. Releases recorded before readiness also prevent replay. Other inputs, pointer and QWERTY are untouched.

**Consequence of separate inputs:** if two MIDI inputs hold the same pitch, each is now an owner. The second press retriggers the envelopes, and the note lasts until both are released, exactly as pointer and QWERTY already behave together. Previously the second press was ignored and either release ended the note.

CC 120/123 panic messages are not handled here.

### Initialization pending versus powered off

- **Initialization pending** means no audio context exists yet, from page load until the first power-on completes. MIDI ownership is kept, however long that takes. On-screen keys and QWERTY stay disabled, as before; they join the same ownership order once the context is ready.
- **Explicit power-off** suspends an existing context and keeps its graph, so no readiness replay happens. A note held across a power cycle continues and is not attacked again.
- **Browser suspension** keeps its existing semantics; this PR does not touch that path.

**Existing behavior that needs a separate product decision:** a MIDI note pressed *while the instrument is explicitly off*, and still held at power-on, sounds at power-on. If released while off, it stays silent. Native checks gave the same result on main and on this branch. On-screen and QWERTY presses are ignored while off, so the sources differ.

### Regression validation

The #8 diagnosis is now an ordinary test. Its handback assertions are kept, and it additionally requires the note to sound at readiness without another event. Its redundant integrity companion is removed. The URL-volume expected failure is unchanged.

`midiReadiness.test.tsx` adds **38 cases** (23 in the first version of this PR, 15 with the review corrections). They render the real MIDI device setup and message handler, `Keyboard`, core nodes, three voices, modulation manager, filter envelope and ownership gate, on the recording context. They cover:

- held, released (note-off and velocity 0) and multiple notes, with handback before and after readiness;
- one held note under root StrictMode, where React replays mount effects before the note arrives (see the correction below);
- no glide into the replayed note, then normal glide on handback; tuning, bend and modulation applied to the replay;
- **muted OSC3 receiving the replayed note, then joining at the correct pitch without a new attack** (the gap found while reviewing PR #23);
- exactly one note-specific filter attack, including a filter that loads later, with and without the 200 ms modulation-mode delay;
- MIDI, QWERTY and pointer ownership, including the same pitch held by all three;
- input inside the commit-to-activation window;
- context replacement, stale callbacks, disposal followed by a new context, power cycling and later parameter edits;
- pointer and MIDI notes accepted, and a note released, while a replacement context commits, checked by pitch, filter attack and VCA;
- input disconnection before readiness, between commit and activation, while the filter loads, during the 200 ms modulation-mode delay and during normal playback; with another input, the same pitch on two inputs, an inactive input, reconnection and an input first connected after page load.

For the readiness fix, **19 tests fail** against main's production code: 18 of the first 23 cases and the #8 diagnosis; the other five are controls. For the review corrections, **13 of the 15 added cases fail** against `6c3e13e`, all at behavioral assertions; the other two are controls (a release during replacement, and one pitch held on two inputs). Fourteen plausible incomplete or incorrect fixes were also tried, and every one is rejected. They include fixing only the first-context clear, replaying the first or every held note, a timer-based replay, replaying on every rerender, ignoring early releases, skipping muted OSC3, dropping the filter's note and letting the ledger survive replacement. Thirteen more target the corrections, including a passive clear, releasing every MIDI input, matching ids by prefix, releasing newest first and leaving keys marked as pressed. All are rejected; one (an input connected after page load) was missed at first, and a case was added for it.

At `fe41b25`, the complete gate passed **777 tests / 64 files: 776 ordinary passes and one guarded expected failure**, plus lint, Stylelint, app/test TypeScript, filter rebuild and runtime checks, production build, distribution and audio/offline checks. `VOICE_AUDIT_RED=1` fails exactly once, for URL volume.

**StrictMode correction (review of PR #25).** The case first labeled "StrictMode true" placed StrictMode inside the test providers. React does not replay mount effects there, so the case repeated the ordinary one and validated nothing about StrictMode. StrictMode is now at the root, as in `main.tsx`, and every case asserts how often its mount effect ran (twice under StrictMode, once otherwise). Production code was already correct and is unchanged. Removing `graph.retired = false` from the activation effect previously passed the whole unit suite; it now fails this case, because the replayed cleanup leaves the pre-readiness graph retired and the held note is refused. StrictMode coverage is limited to this one case: mount, one early note, readiness and release. The native checks on the Vite app also run under the application's own root StrictMode; production builds do not replay effects.

### Native verification

`scripts/midi-readiness.check.mjs` loads the real page with two stubbed MIDI inputs and the patch supplied by URL, sends MIDI before power-on, then clicks the real power button. It measures pitch and silence **at the application's final output**, with hardware output muted. Because it needs no module access, it runs on both the Vite app and the production build. Six scenarios per rate:

- **held:** C4, C5 and G4 held; G4 sounds, then QWERTY and pointer overlaps, handbacks, a power cycle and final silence, with exactly seven filter attacks and one release;
- **released:** early-released notes stay silent and send no filter message, and a new note still plays;
- **filter:** the filter download is held back; the note sounds and hands back meanwhile, and only the owned note reaches the late filter;
- **osc3:** muted OSC3 is silent, then joins at the replayed pitch without a new attack;
- **disconnect:** one of two inputs disconnects before power-on, while the filter loads, while active and while inactive; the other input and QWERTY keep their notes, with exact filter attacks, and the last disconnect ends in silence;
- **orphan:** the only input disconnects before power-on, and again after the context is created but before the instrument is ready; nothing sounds, and the same key plays after reconnecting.

At `fe41b25`, all **96 rendered checks (32 per rate)** passed at actual 44.1, 48 and 96 kHz on the Vite app, and again on the production build. On unfixed main at 48 kHz, held, filter and osc3 fail; released passes. On `6c3e13e` at 48 kHz, disconnect and orphan fail by sounding the lost note. The replacement race is covered only by unit tests, because the application never replaces a live context. The existing `voice-app` (three rates), `voice-browser`, `voice-architecture-audit --verify` and compiled `first-note-startup --verify-power-tail` checks also pass. Browser checks ran one at a time, in headless Chrome for Testing 143.0.7499.4 on macOS.

```sh
# Vite on 5181 or a compiled preview; isolated Chromium CDP on 9231. All three rates by default.
VOICE_BROWSER_URL=http://127.0.0.1:9231 VOICE_APP_URL=http://localhost:5181/ node scripts/midi-readiness.check.mjs /tmp/midi-readiness.json
```

### Limits

- **Physical MIDI is unverified.** The inputs are stubs and disconnects are simulated state-change events. Device timing, drivers, permission prompts, real unplugging and sleeping Bluetooth devices are not covered. If the browser does not report a disconnect, the note still sticks. A key pressed before the page has MIDI access is never reported to the page and cannot be recovered.
- **An early-held note starts unfiltered, for as long as the filter takes to become available.** `useFilterNode` deliberately plays dry sound until the filter has downloaded and initialized, and readiness replay starts the note as soon as the core nodes exist, so a held note always begins in that gap. With a low cutoff this is a bright onset. **There is no fixed upper bound:** a slow download extends it, and if the filter fails to load the sound stays unfiltered. The 30–50 ms (production build) and 160 ms (Vite) measured during review are single-machine observations with local files, not a limit or a typical figure. The fallback is not new; on main, a key pressed right after power-on has the same onset. Replay makes it routine for early-held notes. No change is made here.
- **MIDI panic remains open** (checklist #14): CC 120 and CC 123 are ignored.
- The activation-window cases run in the unit suite with real DOM events. The window is too short to hit reliably in a browser check.
- Filter evidence is the message sent to the worklet. The Phase 6 filter limitations above still apply.
- Firefox, Safari, listening, OS interruptions and memory remain unverified. URL-volume validation, OSC3 drone, footage, filter DSP and branding are unchanged.


## PR #25: generation-safe ownership and MIDI registration teardown

This correction starts from **`fe41b25`** on the existing `fix/midi-readiness-handoff` branch. It resolves the three P2 findings from the targeted independent re-review. The preceding layout-order argument and same-object reconnect results are historical, not the guarantees of the corrected implementation. CC120/CC123, filter DSP, pitch composition and the existing power policy remain out of scope.

### Audio ownership boundary

There is one authoritative held-note Map. Each entry is tagged with an explicit context-lifetime generation. A generation can claim ownership only from its recorded predecessor; it cannot switch the ledger back from a successor. Claiming a successor adopts pending notes from the no-context initialization generation, preserving insertion order and source priority, or discards the retired real context's entries. This claim can occur synchronously on an input callback before React effects run, or at normal activation. It does not depend on layout cleanup being first.

Cleanup marks **only its own generation** retired. It never clears another generation's accepted notes. Retired callbacks cannot enter the ledger, retrigger an envelope or publish a note. The predecessor link is severed after transfer rather than retaining a chain of old contexts. Native closed contexts reject new input; disposal to a no-context generation can collect newly pending input for reinitialization. Graph/VCA lifetime remains separate, so existing same-context graph initialization and power-cycle reuse are unchanged.

StrictMode can reconnect the same generation after its simulated cleanup. Retirement initially makes its entries inert rather than destructively deleting the only copy; a real successor prunes them, while reconnection of the same generation preserves legitimate ownership. An unmounted hook's ledger is never adopted by a new hook instance. This does not claim heap/GC reclamation when external code deliberately retains old callbacks.

The controlled React regression publishes the replacement callback from an insertion effect, then dispatches a **native synchronous event** from descendant layout cleanup. Publishing itself does not update state. React's delegated pointer events are disabled during this phase, so dispatching only a React pointer event would not test the race. The test verifies that the replacement context accepted E4, then requires one correctly tracked filter attack, sounding pitch and an open VCA. Repeated A→B→C→D transitions test both root StrictMode settings, old callbacks, one-shot replay, retirement of old G4 and final silence; closure/reinitialization is covered separately. The new behavior no longer relies on the statement that input cannot arrive during a commit.

### MIDI registration and subscription lifetime

The existing per-device source names (`midi:<input id>`) and physical-key Map are retained. Registrations track the **actual port object**, live flag and installed handler. This is device metadata, not a second note-ownership ledger.

- Disconnect invalidates the registration before releasing its notes, detaches its handler and removes the registration. The existing oldest-first release still produces at most one appropriate handback/release and preserves other devices, pointer and QWERTY owners.
- A connected fresh object with the same ID replaces the old registration; same-object reconnect creates a fresh lifetime too. Repeated connect/disconnect notifications do not duplicate handlers or releases. An old object's late disconnect cannot release the replacement's notes.
- A retained message callback must still be live, belong to the current registration, remain the installed handler and have a connected port. It cannot resurrect ownership after disconnect, replacement or teardown.
- Each access request/session has an explicit active lifetime. Late permission resolution/rejection after cleanup cannot attach handlers, overwrite a newer subscription or update component state. StrictMode's first request can resolve after its second without stealing the binding.
- Teardown nulls `onmidimessage` and `onstatechange` only when they still equal the callbacks it installed. Old teardown cannot remove a newer registration's callbacks. Retained state-change callbacks and retry/reset controls become inert.
- Disabling or reconfiguring a **live** adapter releases its owned registrations, avoiding a stuck note when the responsive mobile breakpoint disables MIDI. Component unmount instead retires the instrument generation and invalidates MIDI publication. Retry/reset explicitly retires the old registrations before requesting access again.

`useMidiHandling` clears its physical-key/pending-controller bookkeeping and synth reference on unmount. Its committed synth reference updates in layout. For source-aware synths the ownership gate is the sole publisher of active-note transitions; the MIDI adapter no longer republishes a retired gate's null result over a newer instrument. Legacy synths without source ownership retain their existing fallback publication. Approved same-pitch behavior is unchanged: a second device retriggers once, duplicate presses from one device do not, and either owner's release leaves the other held.

### Tests and verification

**19 ordinary cases added:** nine integration cases in `midiReadiness.test.tsx` and ten registration/session cases in `useMidiDeviceSetup.test.tsx`. They cover the commit reproduction, multiple generations under root StrictMode, closure/reinitialization, fresh same-ID port objects, repeated reconnect/disconnect, retained message/state callbacks, pending access resolution and rejection after unmount, reversed StrictMode request resolution, remount before an old request resolves, newer callback ownership during old teardown, and live-adapter disable. All existing 38 readiness/disconnect cases remain, with no weakened assertions.

The final tests were copied into a scratch archive of **`fe41b25`**: **16 fail and 41 pass** across those two files. Failures occur at the intended ownership, handler/subscription identity and stale-state assertions, without fixture TypeErrors or missing imports. Four original review probes specifically reproduce lost replacement E4, a null fresh-port handler, stale message resurrection and a retained disconnect clearing C5. The new analytical A4 comparison uses the established double-precision numerical bound; no timing tolerance or existing numerical target changed. The shared mock's `close()` is a spy, so the closure case explicitly publishes its native closed state instead of assuming the fake does that automatically.

At `064d6cc`, the complete quality gate passed **796 tests / 65 files**, comprising **795 ordinary passes and the one preserved URL-volume expected failure**. ESLint, Stylelint, application/test TypeScript, byte-for-byte filter rebuild, 37 filter runtime checks, production build/distribution/source/notices checks and six audio/offline checks pass. Red audit mode still fails exactly once at the named URL-volume `ConfirmedDefect` assertion; all 120 ordinary audit cases pass. No expectation for the unrelated bug is weakened.

### Native validation and limits

The updated `midi-readiness.check.mjs` uses realistic simulated map removal/addition, fresh port objects with the same ID, explicit late callbacks from retired ports, repeated disconnects and two-device same-pitch retrigger/release. It retains the earlier readiness, early release, filter loading, muted OSC3 and power-cycle checks. The final **production build** is served on an isolated preview; requested/actual rates are checked sequentially at **44.1, 48 and 96 kHz**, with hardware output muted and no system volume/mute changes. All six scenarios passed at each actual rate: **35 rendered pitch/silence checks per rate (105 total)**, plus filter-message, registration and source-count assertions. Each run retained one context, three voice oscillators, three modulation sources and zero source stops through the scenario. Chrome for Testing 143.0.7499.4 was used headlessly on macOS.

```sh
# Built preview on 5188, isolated CDP Chromium on 9238; run one rate at a time.
VOICE_BROWSER_URL=http://127.0.0.1:9238 VOICE_APP_URL=http://localhost:5188/ node scripts/midi-readiness.check.mjs /tmp/pr25-lifecycle-native-44100.json --rate=44100
# Repeat sequentially for --rate=48000 and --rate=96000.
```

These are **simulated MIDI events/state changes**, not physical hardware verification. Context-replacement commit ordering, retained subscriptions and pending permission races are deterministic integration tests; the production application still has no UI path for live context replacement. Browser output proves final-path sounding pitch/silence, not complete filter DSP accuracy. The early dry/unfiltered interval remains the existing unbounded fallback until the filter loads (or indefinitely if it fails). Firefox/Safari, actual USB/Bluetooth unplugging or sleep, permission UI, listening/click/timbre, real OS interruption recovery and memory/GC remain unverified. No claim is made of audio-rate modulation, eliminated main-thread jitter or DSP/sample-rate corrections.


## PR #25: published active note and immediate reclaim regression

Follow-up to **`064d6cc`**, on the existing PR branch. This change addresses stale **published** active-note state and the missing immediate reclaim test. The held-note ledger, predecessor boundary, MIDI registration/session design and power policy are retained; MIDI retry/reset, CC120/CC123, URL volume and DSP remain outside this correction.

### Publication follows ownership

Previously, retiring a real context dropped its owned notes but left `activeKeys` reporting the old note. Native closure and instrument unmount could leave the same stale publication. Publication is now associated with its generation by a store-scoped **owner token**, containing no second note value or held-note collection. Retirement clears `activeKeys` only if that generation still owns its publication. Comparing note values would be insufficient: a valid successor can own the same G4.

A real-context successor clears retired publication when it discards retired ownership. Initial no-context MIDI adoption instead transfers the pending note's publication to its new generation. Context `statechange` handling retires and clears only the closed generation's entries and publication; suspension does not. Cleanup removes that listener, retires its own generation and conditionally clears its publication. A closed or unmounted old instrument therefore cannot publish null over a successor, whether its note is different or identical. StrictMode's reconnection restores the derived publication from the existing ledger only when another generation has not already published; it does not retrigger an envelope for that restoration.

The application also had a redundant writer: `Minimoog` mapped Keyboard input notifications back to `setActiveKeys`, even though the source-aware synth already publishes accepted transitions. A retired Keyboard's unmount cleanup could call that wrapper after the gate rejected its release, clearing a same-pitch successor. Those application-level writes are removed. The generic Keyboard notification API and legacy consumers are unchanged. The real Keyboard/ownership fixture now follows that application wiring, and an actual `Minimoog` integration test rejects reintroducing duplicate writes on press, release or cleanup.

### Immediate reclaim contract

The controlled React-commit fixture invokes the retired synth's `noteOn` **immediately after** the replacement accepts E4, before passive cleanup can mask a missing ownership check. It requires: accepted E4; a null reclaim result; published E4; no retired filter or loudness attack; one replacement attack; and the correct sounding pitch. A separate timeline assertion rejects even a transient null publication after successor acceptance, rather than allowing later effects to repair it silently.

In a temporary scratch copy, removing **both** `if (owner.current !== generation.previous) return false` and `if (previous) previous.retired = true` makes this test fail at its named assertion: **“retired generation cannot reclaim immediately after E4 acceptance: expected 'G4' to be null.”** The generation design itself was not changed to make the test pass.

Removing the publication-owner check separately fails both same/different-pitch successor cases and the transient-publication timeline (which observes E4 → null → E4 under that mutation). The final tests against `064d6cc`, with event-capable fixtures, give **nine intended failures and four passing controls** for the selected new contracts. There are no fixture TypeErrors or missing-import failures in those runs.

### Quality gate and fixture changes

**13 ordinary tests added:** replacement with/without root StrictMode, native closed-state notification, ready/pending unmount, same/different-pitch successor instruments, successor acceptance during old closure/cleanup, immediate reclaim, pending publication through StrictMode replay, serial remount, retired Keyboard cleanup and application duplicate-writer rejection. Existing assertions and the single URL-volume expected failure are retained. No arbitrary timing tolerance is introduced.

The shared AudioContext mock lacked event methods. It now delegates `addEventListener`, `removeEventListener` and `dispatchEvent` to a real EventTarget. It still does not automatically advance lifecycle state or implement Web Audio scheduling; closure fixtures explicitly set `closed` and dispatch `statechange`. Two older smoke fixtures now use that shared typed context instead of a cast object with only `currentTime`. This is an event-model correction, not a production compatibility fallback that hides broken fixtures.

Complete quality gate: **809 tests / 65 files: 808 ordinary passes and one guarded URL-volume expected failure**, plus ESLint, Stylelint, application/test TypeScript, byte-for-byte filter rebuild, 37 runtime filter checks, production build/distribution/source/notices checks and six audio/offline checks. Red audit mode retains exactly one designated URL-volume failure and 120 ordinary passes.

### Targeted native validation

The production-build `midi-readiness.check.mjs` retains its previous six scenarios and adds native closure/publication coverage. Keyboard `aria-pressed` state observes the real application's derived `activeKeys` without importing a test store. A held MIDI G4 remains published through explicit power-off/suspend and resume, then a direct native `AudioContext.close()` must clear the published key. DOM publication assertions are reported separately from rendered audio measurements.

At requested and actual **44.1, 48 and 96 kHz**, run sequentially in isolated headless Chrome for Testing 143.0.7499.4 on macOS, all seven scenarios passed: **36 rendered pitch/silence checks and four DOM publication checks per rate (108 rendered + 12 publication total)**, along with the existing filter-message, registration and source-count checks. A fresh browser profile is used for the final production build to avoid validating a cached earlier release. Destination output is muted; system volume/mute is unchanged.

```sh
# Production preview on 5188; isolated CDP Chromium on 9238. Run sequentially.
VOICE_BROWSER_URL=http://127.0.0.1:9238 VOICE_APP_URL=http://localhost:5188/ node scripts/midi-readiness.check.mjs /tmp/pr25-publication-native-final-44100.json --rate=44100
# Repeat for 48000 and 96000.
```

Replacement ordering, unmount/remount, immediate reclaim and publication mutations are deterministic integration/scratch tests; the application has no live-context replacement UI. Native validation checks closure and ordinary held-note power behavior, not actual OS interruptions or automatic reinitialization of a closed context. MIDI events/disconnects remain simulated. Physical MIDI, Firefox/Safari, permission UI, listening, memory/GC and filter DSP fidelity are unverified. The existing unfiltered loading/failure fallback and all unrelated deferred work remain unchanged.


## URL oscillator-volume containment (finding #6)

Baseline: clean latest main `04eb7e2`, after PR #25; baseline suite: 809 tests. The fix is confined to the URL decoder. All three oscillator-volume fields share one complete-decimal parser: trim whitespace, require a whole numeric string, reject non-finite results and values outside 0–10, and use the established **URL default 5** for invalid or missing values. Startup patch defaults (9.5/5.5/6) are distinct and unchanged. Zero, fractional values, boundaries and decimal exponent notation remain valid. No audio component duplicates this validation; other URL fields and branded constructors are unchanged. This does not certify arbitrary programmatic state writes or implement the Phase 7 URL schema.

Regression coverage includes all three fields with nonnumeric strings, NaN, positive/negative Infinity, empty/whitespace, range violations, partial numbers, overflow and nondecimal syntax; valid zero/boundaries/fractions/exponents, missing fields, absent oscillator objects, and every shipped preset serialized through the real share-link encoder. The original #6 effect-escape diagnostic is an ordinary passing contract; its now-redundant expected-failure integrity companion is removed. No behavioral assertion is weakened. Against a scratch archive of baseline main, the final tests produce **34 intended failures / 191 passes**: 33 parser assertions plus the named native-nonfinite effect escape assertion. No fixture exceptions substitute for the intended failures.

**Strengthened after independent review.** `5junk` could not detect partial parsing, because both `parseFloat` and the default give 5; it is now `7junk`. Three incorrect parsers had passed every test: one built on `Number()` that accepts hexadecimal, one that rejects negative exponents and one that rejects leading decimals. Each now fails exactly three cases, one per oscillator, at `0x7`, `1e-7` and `.5` respectively. A parser that accepts trailing junk also fails at `7junk`.

Complete quality gate: **903 ordinary tests / 65 files**, zero expected failures, ESLint, CSS, app/test TypeScript, byte-for-byte filter rebuild, 37 filter runtime checks, production build, distribution/source/notices and six audio/offline checks pass. All original nine findings are resolved; remaining roadmap and DSP work is independent.

Native validation uses the production app and `scripts/midi-readiness.check.mjs --volume-urls`. Each of three oscillator fields is loaded with bad, NaN, Infinity, empty, -1, 11 and 7junk. The affected oscillator is the sole enabled voice (OSC3 keyboard control enabled); its fixed detune is accounted for in effective rendered pitch. Each page powers on, sounds G4, releases to silence, sounds C5 and releases, while rejecting page errors and unhandled promise rejections and checking three voices/three control sources with no stops. Output is routed to a zero-gain hardware sink. Pitch sampling waits for the recorded filter-attack message and the existing analyser window; early exploratory samples taken before that readiness boundary included filter startup transients. The existing pitch error bound is unchanged. See validation results below.

### Deferred PR #25 observations (non-blocking)

- Add explicit regression coverage for statechange listener removal, beyond the existing closure and stale-cleanup behavior contracts.
- Strengthen MIDI retry/reset and late permission-rejection coverage. Existing tests cover portions of session teardown, but are not a complete retry/reset matrix.
- Generation identity currently relies on useMemo retention; review that identity guarantee in a future lifecycle-focused change.
- The shared active-note store assumes one instrument. The publication token protects newer ownership; it is not a multi-instrument state model.

These are recorded review observations, not implemented improvements in this PR. CC120/123, OSC3 drone, footage, filter DSP, branding and comprehensive URL validation remain out of scope.


### Final native results and limitations

Production-build headless Chrome for Testing 143.0.7499.4 on macOS passed **63 malformed-URL startup pages and 252 rendered pitch/silence assertions**, sequentially at actual 44.1, 48 and 96 kHz (21 pages / 84 checks per rate). No page error or unhandled promise rejection occurred; all pages retained one context, three voice oscillators and three modulation sources with zero source stops. After `7junk` replaced `5junk`, the full matrix was rerun on the production build with the same result; that rerun used one isolated browser per rate, with the three rates in parallel. Reproduce against an isolated CDP browser and built preview:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9238 VOICE_APP_URL=http://127.0.0.1:5188/ node scripts/midi-readiness.check.mjs /tmp/url-native-44100.json --volume-urls --rate=44100
# Repeat sequentially for 48000 and 96000.
```

MIDI note events are simulated; physical hardware, Firefox/Safari, listening, permission UI, OS interruption and memory/GC were not verified. Hardware output was muted through the graph, without changing system volume/mute. The checks establish startup and final-path playability for these malformed volume fields, not comprehensive URL safety or filter/effects DSP fidelity. Existing unfiltered readiness fallback is unchanged.

**What each layer proves:** the native checks establish successful initialization, pitch and silence. They do not measure loudness, so they cannot confirm which volume was applied. The unit tests establish that the fallback volume is exactly 5. The empty value and `7junk` also initialize and sound with the old decoder, so natively they are controls; the unit tests are what reject partial parsing.

Unit tests additionally cover negative Infinity, whitespace, overflow, nondecimal syntax and valid/missing/preset values not individually repeated in the native malformed-page matrix.


## MIDI panic preparation after PR #26

Baseline: main `6cb81a7` (PR #26), 903 ordinary tests / 65 files, no expected failures. Physical MIDI verification remains open.

At the baseline, the MIDI adapter masked the status byte to its message type and used `midi:<input id>` ownership without the channel nibble. Consequently same-pitch notes from different channels on one device collapsed. Channel identity must be included consistently in note-on/off, device disconnect and panic selection. This can extend the existing source representation and single generation-scoped ledger; no second ownership ledger is proposed. Existing device-registration liveness checks must continue to guard panic messages as well as note messages.

CC123 should bulk-release only the sending device/channel, preserving release-envelope behavior and producing at most one handback or release. CC120 must additionally bypass the affected voice's release envelope. The current VCA and downstream delay/reverb paths are shared across all sources. Closing the VCA cannot erase buffered effects; globally clearing those effects would also discard unaffected sources' tails. Strict source-selective removal of already-mixed tails is unavailable in the current graph.

**Product decision approved:** source-scoped CC120 removes affected owners, cuts the affected active voice immediately (or hands back to the remaining highest-priority owner), and preserves already-mixed shared effects tails. It must not interrupt an unaffected active owner. A release-tail cutoff also needs narrowly scoped provenance metadata after the held ledger becomes empty. This does not require retaining a second collection of held notes. This is an intentional application-specific interpretation of CC120: it terminates the affected shared voice, not all audio at the output. Separate effects lanes, master muting and shared-buffer clearing are not approved.


### MIDI panic implementation

The MIDI adapter encodes a device/channel tuple (zero-based channel nibble) as a JSON source key. JSON encoding avoids collisions with arbitrary port IDs. Note-on, note-off and panic use that same identity; disconnect enumerates all 16 channel identities for its device. Existing registration/session guards reject stale or disconnected callbacks before dispatch. Modulation and pitch-wheel behavior are unchanged.

The existing generation gate exposes one bulk `releaseSources` operation. It removes matching entries from its single ordered Map, then performs at most one normal handback or release and publishes the selected note once. CC123 keeps normal envelope release; CC120 with no remaining owner resets only the existing VCA automation to zero on the current AudioContext timeline. Both cancel any affected queued filter attack through the existing release path. There are no timers, graph reconnections, source stops, new audio nodes, or shared effects writes in this implementation.

Each generation retains only the source identity of its last actually triggered voice, not another active-note value or held-note ledger. This provenance survives normal note-off, allowing CC120 to silence an already released tail only when its source matches. Any new attack updates provenance; a cutoff clears it, so repeated panic is inert. A retired generation cannot enter the gate or cut a successor's VCA. Channel/device panic never releases unrelated pointer/QWERTY owners; handback uses the existing attack/filter/glide policy.

CC120 shared delay/reverb tails are deliberately preserved. The VCA is upstream of both effects, so old buffered audio may remain audible after a panic. This is not a claim of standards-complete immediate silence of all output. CC123 also preserves shared tails. Physical MIDI verification remains open.


### Panic regression and quality-gate evidence

**33 ordinary cases added** to the established readiness/real Keyboard fixture. They exercise both CCs before readiness and during the controlled commit, all affected pending notes, queued filter readiness, distinct release behavior, repeated commands, multiple notes per device, same-pitch ownership on channels 1/16 and separate devices, active/inactive owners, pointer/QWERTY handback, unrelated release tails, tail ownership after channel handback, normal release on disconnect, device disconnect across channels, stale callbacks after reconnect/unmount/remount, a retired generation callback, recovery and stable gain/oscillator/control-source/connection allocation over 100 notes. Existing readiness, lifecycle, URL and pitch regressions are preserved.

The final tests against a scratch archive of main `6cb81a7` yield **26 intended assertion failures / 66 passes** in that file. Only the optional API's type declaration is supplied in scratch; runtime production code is historical. Failures identify missing ownership removal, collapsed channel ownership, continued release after CC120, missing handback and replayed pending notes. There are no TypeError or ReferenceError fixture failures; unaffected-tail and lifecycle controls also pass historically and complement the positive cutoff contracts.

Complete quality gate passes: **936 ordinary tests / 65 files**, zero expected failures; ESLint, CSS, app/test TypeScript, byte-for-byte filter rebuild, 37 runtime filter checks, production build/distribution/source/notices and six audio/offline checks. The release checklist header/table now records the PR #26 merge `6cb81a7` and 903-test baseline, and identifies PR #26 as resolving malformed oscillator-volume finding #6.

### Native panic verification

The production-build `midi-readiness.check.mjs --panic` runs a dry scope/release scenario and separate delay-only and reverb-only scenarios. It checks actual sample rate, pending channel handback at readiness, native long release under CC123, CC120 cutoff of that released voice, same-pitch channel/device priority, pointer/QWERTY handback, stale reconnect callbacks, 100 note/panic sequences with stable connections, subsequent playback and repeated panic. It locates the real application VCA by its dry/delay/reverb connections and measures dry VCA output separately from final output. Each isolated wet-path check requires a sounding precondition, VCA zero and dry silence after CC120, nonzero surviving wet audio and unchanged routing. No graph/effects state is reset by the fixture.

Pitch measurements use the existing numerical bound and subsequent analyser windows after filter transitions; exploratory startup-window pitch estimates included filter transients and were excluded from steady pitch measurement. CC120 is scheduled on the AudioContext timeline at currentTime; native observations occur at render/analyser granularity, not a guaranteed zero-latency sample deadline. Unit tests assert the immediate zero automation independently.


Final production-build Chrome for Testing 143.0.7499.4 on macOS passed **nine scenarios, 48 signal assertions and 18 DOM publication assertions**, sequentially at requested/actual **44.1, 48 and 96 kHz**. A fresh isolated profile avoids cached exploratory builds. Each rate passes 14 dry-scope/release/playback signal checks plus an isolated surviving-delay check and an isolated surviving-reverb check. At each rate, both effects tests measure VCA gain **0** and dry RMS **0** after CC120, with final-path wet RMS as follows:

| Actual sample rate | Delay-only output RMS | Reverb-only output RMS |
| --- | --- | --- |
| 44,100 | 0.006818 | 0.000744 |
| 48,000 | 0.006973 | 0.000769 |
| 96,000 | 0.008035 | 0.000944 |

These are observed nonzero tails, not loudness/timbre reference targets. The tests assert zero dry output and nonzero wet output rather than those exact RMS values. The instrumentation adds analyser probes, not production nodes. Three voice oscillators and three modulation sources remain live with no stops; native note/panic stress preserves connection counts.

```sh
# Production preview and isolated CDP Chromium; run rates sequentially.
VOICE_BROWSER_URL=http://127.0.0.1:9238 VOICE_APP_URL=http://127.0.0.1:5188/ node scripts/midi-readiness.check.mjs /tmp/panic-native-44100.json --panic --rate=44100
# Repeat for 48000, then 96000.
```

MIDI and disconnects are simulated; physical device/channel delivery, USB/Bluetooth behavior and hardware panic buttons remain unverified. Hardware output is muted with a zero-gain sink, without changing system volume/mute. No Firefox/Safari, listening/click/timbre, OS interruption, memory/GC or full filter DSP certification is claimed. Immediate VCA cutoff intentionally bypasses release smoothing; audible click behavior was not assessed. Initialization commit races and stale/unmounted generation behavior are deterministic React tests. The known unfiltered readiness interval and Phase 6 filter-envelope/cutoff defects are unchanged. CC120's preserved effects tails are deliberate application behavior, not a promise of total output silence.


## Footage range correction after PR #27

Implementation: [PR #28](https://github.com/stevebarakat/Minimoog/pull/28), merged as `6710a93`.

Baseline: merged main `c2dcdf8`, PR #27, **936 ordinary tests / 65 files**, no expected failures. MIDI panic/disconnect implementation is merged; physical MIDI verification remains open.

The internal reference is concert pitch: `noteToFrequency("A4")` is 440 Hz, and the factory passes that value directly to the shared base oscillator. Historical multipliers were 32′=0.25, 16′=0.5, 8′=0.5, 4′=2, 2′=4, LO=0.5. Only 8′ contradicted the other four musical footage settings: 16′→8′ was unison and 8′→4′ jumped two octaves. The correction is **8′=1**. At neutral A4 the five outputs are **110, 220, 440, 880, 1760 Hz**.

The [original instrument operation manual](https://device.report/m/cc17b7bc53459dc6d7cdfba6e2d1fff7cc9e5cbbff1b122784f86e272ddbd724) describes octave spacing for the musical positions and separate sub-audio LO operation. Eight-foot concert-pitch semantics agree with the other four existing factors and the MIDI note conversion. Earlier audit statements retaining half-frequency 8′ describe historical baselines, superseded here. Each oscillator set to 8′ intentionally sounds one octave higher; no serialized values change. The oscillator fundamentals undergo a uniform octave transposition only when all audible oscillators use 8′; this does not transpose the entire filter/noise/effects path. Mixed-range presets and shared patches change their internal oscillator intervals: 8′ versus 16′ changes from unison to an octave, and 8′ versus 4′ from two octaves to one. The patch voicing therefore changes, not merely its overall register. OSC3's synthetic modulation-source calculation uses the same table, so its 8′ rate also doubles. Its sampling expectations are updated without changing cadence or depth.

LO remains ×0.5 for compatibility in this focused correction. That does not reproduce the manual's sub-audio behavior. No exact LO calibration is established by this change; it remains a separate checklist item. OSC3 drone behavior and keyboard-off tuning are untouched.

Production changes only one table entry in `src/components/OscillatorBank/audio/baseOscillator.ts` (`rangeToMultiplier`). All three oscillator keys of the shared factory hook keep the existing frequency owner, tuning bridges, intrinsic bend, connected modulation, clipping and sample-rate headroom. A range change during glide retains the existing five-millisecond retargeting behavior; this PR does not redesign glide scheduling or deadlines.

Twenty-one cases comprise one mapping/ratio check, five base-oscillator cases with an explicit two-second glide and a range change 500 ms into it, and fifteen cases selecting the shared factory hook's three oscillatorKey values across five ranges. The factory cases use the standard base-oscillator creator, detuneCents=0 and volumeBoost=1; they do not cover three distinct registry factories, custom waveforms or the app's +2/−1/0-cent offsets. Their default glide lasts about 20.94 ms, so the later range change occurs after it has completed; these verify held pitch and final glided pitch, not an in-flight factory range change. Existing pitch, MIDI, modulation and envelope tests retain their assertions with corrected 8′ frequencies and sample-rate-aware ceiling expectations. The final footage and voice-pitch tests run against a scratch archive of historical main produce **45 intended assertion failures**, including all 21 new cases; no fixture exceptions. The corrected full suite passes **957 tests / 66 files**, with no expected failures.

Quality gate: ESLint, CSS, application/test TypeScript, byte-for-byte Emscripten 4.0.14 filter rebuild, runtime filter checks, production build, distribution/source/notices and six audio/offline checks pass. Native Chromium verification is recorded below after completion.

Native verification: isolated Chrome for Testing 143.0.7499.4 on macOS, source-served hook graph via Vite, sequential actual/requested **44.1, 48 and 96 kHz**: **57 rendered pitch checks**, **nine OSC3 activation/sustain/glide/handback checks**, and **six offline automation renders** pass. Fifteen new checks measure held-note footage changes (all five musical settings at each rate). Existing tuning/bend/modulation, 100-note resource stability, release silence and teardown checks pass with the corrected reference. Measurements retain the existing sample-span-derived numerical bounds. The fixture explicitly restores non-glide mode before its steady pitch controls; an initial fixture run incorrectly left glide enabled and failed its next-note steady-pitch assertion. No bound was relaxed.

Reproduce with isolated Chromium exposing CDP at port 9241 and Vite at 5191:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9241 VOICE_APP_URL=http://127.0.0.1:5191 node scripts/voice-browser.check.mjs /tmp/footage-native.json
```

These are native hook-graph measurements, not compiled-app UI gestures, listening/timbre/click assessment or physical MIDI verification. Hardware output remains muted through the fixture's zero-gain sink, without changing system volume. Firefox/Safari and Phase 6 DSP remain unverified. The production build and its offline/distribution checks pass separately.


## Immediate filter attacks after PR #28

**Superseded timer-only implementation record (`347d7e6`).** Its message-ordering checks did not establish an audible contour. It was blocked and replaced by the combined WASM cutoff-owner correction, merged in PR #29 as `72d836c`; see [the merged implementation](#approved-combined-cutoff-owner-implementation-on-pr-29). All scope statements and validation counts in this section describe that earlier timer-only snapshot, not current main.

Baseline: merged main `6710a93`, PR #28, **957 ordinary tests / 66 files**, no expected failures. The footage correction is merged. The earlier footage implementation section's pending-review status describes its pre-merge record.

`useFilterEnvelope` already waits for an acknowledged filter node via its existing context-scoped pending-request slot. Its additional 200 ms wall-clock timer in modulation mode did not establish readiness. Removing that timer sends a ready filter's attack message synchronously at the existing ownership event boundary, just as in non-modulation mode. A short press now delivers attack then release in order rather than losing the contour attack. Every rapid retrigger/handback is delivered with its own owned-note tracking payload, without waiting for a React commit or coalescing events behind the timer.

Only `useFilterEnvelope.ts` changes in production. Attack payloads, optional `forModulation: true`, contour calculations and minimum attack/decay times are retained. Release messages are unchanged. No worklet/WASM, cutoff writer, pitch owner, input ledger, audio graph, sample-rate/clipping policy or state abstraction changes. The timer reference and timer-only cancellation effects are removed; pending readiness requests still belong to their AudioContext, are cleared by release/unmount/context replacement, and replay only the latest owned note when that filter is published. Once an attack is synchronously posted, later cleanup does not retract it; there is no scheduled attack left to cancel.

Regression evidence: tests updated before production changes rejected historical main with **nine intended failures / 116 passes**. Final fixtures run against a scratch archive of `6710a93` produce **27 intended assertion failures / 236 passes**, with no TypeError/ReferenceError fixture failures. Eighteen additional integration cases extend the existing pointer/QWERTY/MIDI × glide × tracking matrix to modulation mode. They require immediate first attack, overlap, handback, cross-source priority and retrigger, with unchanged graph/resource counts and final release silence. Hook tests require same-stack short-note attack/release, uncoalesced rapid notes, no later attack after context/node/mode change or unmount, StrictMode release-before-readiness cancellation and no cross-context replay. MIDI readiness/disconnect tests now require an immediate ready-filter attack and normal release without a late replay.

Complete quality gate passes: **979 ordinary tests / 66 files**, no expected failures; ESLint, CSS, app/test TypeScript, Emscripten 4.0.14 byte-for-byte filter rebuild, 37 runtime filter checks, production build, distribution/source/notices and six audio/offline checks.

Targeted native verification uses the production build and `scripts/midi-readiness.check.mjs --filter-timing`. The instrument records native outgoing envelope messages without changing them, simulates MIDI delivery, uses real pointer/QWERTY DOM events and the real worklet/WASM, and separately holds WASM loading for readiness scenarios. Steady-state gesture checks require the exact message immediately after synchronous dispatch, rather than allowing a wall-time latency tolerance. Both modes retain the flag and note-specific start/release cutoff, and the zero-knob contour times remain 50 ms. This mapping was corrected in the native fixture after its first run incorrectly expected the hook's 5/20 ms minima instead of the existing knob mapping; production contour timing did not change.

Final isolated Chrome for Testing 143.0.7499.4 on macOS passes **18 production-app scenarios and 138 message/silence checks**, sequentially at requested/actual **44.1, 48 and 96 kHz**. These include **102 synchronous event checks**, mode off/on with glide off/on, native filter-acknowledgement replay/cancellation, no late replay after 500 ms, final signal silence, stable routing and one context with three voices/three control sources and zero source stops. These checks establish message ordering and readiness lifetime, not the rendered filter contour or single cutoff ownership. The worklet still ignores `forModulation` and the known Phase 6 envelope lifecycle/cutoff issues remain. No DSP fidelity, click/timbre/listening, physical MIDI, Firefox/Safari, OS-interruption or memory/GC verification is claimed. Hardware output is muted through the existing zero-gain sink; system volume and mute are untouched. OSC3 drone, LO calibration and MIDI lifecycle improvements remain out of scope.


```sh
VOICE_BROWSER_URL=http://127.0.0.1:9242 VOICE_APP_URL=http://127.0.0.1:5192/ node scripts/midi-readiness.check.mjs /tmp/immediate-native-final.json --filter-timing --rate=44100 --rate=48000 --rate=96000
```

Serve the production build on port 5192 and launch isolated headless Chromium with CDP port 9242 and autoplay enabled. No source-module access or store injection is needed in this native matrix.


## PR #29 blocking ownership investigation at 347d7e6

The timing-only checks above do not establish an audible contour. Independent full-app native message capture confirms a later modulation-start `setEnvelopeActive:false`; real-worklet/WASM rendering and native production-app audio controls confirm contour cancellation even at zero modulation wheel. This historical snapshot was blocked from merging. Its combined immediate-attack/single-cutoff-owner replacement was subsequently approved and merged as `72d836c`; the original investigation, demonstrated release/transition dependencies, compatibility choices and rendered-audio regression plan are preserved in [the architectural review](reviews/pr29-filter-cutoff-proposal.md). Stale pitch expectations are recorded [separately for a test-only PR](reviews/pr29-native-pitch-follow-up.md).


## Approved combined cutoff-owner implementation on PR #29

The maintainer approved the architecture and compatibility policy after the `347d7e6` blocker. Expanded PR #29, merged as `72d836c` with 980 ordinary tests / 66 files and 78 DSP/runtime checks, uses one WASM cutoff composer, a normalized contour, independent modulation contribution, real release, continuous attack/decay and actual envelope sample time. Read the [implementation and intentional behavior changes](reviews/pr29-filter-cutoff-proposal.md#approved-implementation-and-verification) before reviewing. No second held-note ledger/envelope engine, audio node or arbitrary delay is introduced. React no longer supplies a competing composed cutoff or cancels the contour. Static ladder processing/coefficient code and all 28 static audio baseline cases are preserved; the two obsolete envelope/override fixture assertions are replaced with behavioral tests, not silently rebaselined.

Evidence: 980 ordinary Vitest tests / 66 files; 78 DSP/runtime checks; exact zero-wheel rendered equivalence and simultaneous contour/modulation across four phases at all three rates; five targeted mutations and six historical rendered failures; the complete quality gate; 18 native readiness/lifetime scenarios and 12 native production-app spectral pages at actual 44.1/48/96 kHz. Full measurements and limits are in the linked proposal and retained JSON. The separate native pitch expectations were left unchanged in PR #29 and subsequently corrected in PR #30 below. PR #29 is merged. Listening and coefficient sample-rate fidelity remain separate open observations, recorded in [the review follow-up](reviews/pr28-pr29-test-follow-up.md).


## PR #28/#29 test-only review follow-up

[PR #30](https://github.com/stevebarakat/Minimoog/pull/30) merged as `3ee013e`, completing these follow-ups with 989 application tests / 66 files and 78 DSP/runtime checks.

Baseline: latest main `72d836c`, merged PR #29, 980 ordinary tests / 66 files and 78 DSP/runtime checks. The [focused follow-up](reviews/pr28-pr29-test-follow-up.md) corrects the two stale native 8′ expectations and source lookup, strengthens noteOctaves/noteTracking payload assertions, verifies resending each changed filter control, and verifies source-function replacement without restarting the modulation sampler. No executable production source, WASM, coefficient or static audio fixture changes are included. A subsequent licensing documentation addendum updates only the dated C header comment/source checksum and matching notices/build instructions; see the follow-up record. Validation and mutation/native evidence are recorded in the linked document. Mixed-range patch interval changes and the precise factory-fixture coverage are corrected above; listening and release-end tracking behavior remain explicitly separate observations.


## OSC3 keyboard-off investigation after merged PR #30

Baseline: latest main `3ee013e`; PR #30's test/documentation/licensing follow-ups are complete, with 989 application tests / 66 files and 78 DSP/runtime checks. The [OSC3 proposal](reviews/osc3-keyboard-off-proposal.md) traces the persistent voice, sole frequency owner, gain gate, tuning/glide/bend and separate synthetic source against the original operation/service manuals. It distinguishes documented behavior from an unresolved absolute hardware anchor and an explicitly optional project-reference approximation. It recommends independent mixer enablement, mode selection within the existing frequency owner, unchanged shared VCA/filter and modulation-source behavior, and separate LO calibration. No production implementation is authorized by this investigation alone; maintainer musical/mapping approval is required. Filter/delay/WASM/MIDI/branding/warmth changes and either processor's removal are excluded.

At the investigation checkpoint, the release checklist recorded the unused non-optimized processor as a separate low-priority maintenance task, including the existing documentation consumers and the checks required before removal. Only documentation was modified at that checkpoint; implementation evidence follows below, after explicit maintainer approval. Hardware calibration and listening are not claimed.


## Approved OSC3 keyboard-independent implementation after PR #30

[PR #31](https://github.com/stevebarakat/Minimoog/pull/31) merged as `ce86b36`. Implementation commit: `62f4792`; merged validation baseline: 1,026 application tests / 67 files and 78 DSP/runtime checks.

The maintainer approved the [OSC3 proposal](reviews/osc3-keyboard-off-proposal.md) and its approximate 440 Hz anchor/logarithmic taper, saved-value handling, preserved tuning/bend/modulation, continuous rejoin and compatibility policy. The focused implementation removes the keyboard-control mixer mute, selects fixed versus tracked pitch inside the existing `VoiceFrequency` owner, and keeps the logical tracked trajectory progressing while off. It introduces no additional source, held-note ledger, timer or frequency writer. Shared VCA/filter gating and envelope/note ownership are unchanged. Native rejoin may now write OSC3 frequency; PR #23's gain-only mechanism is superseded while its held-note/handback contracts remain protected.

The voice remains gated by the common VCA; it is not an always-audible output bypass. Saved patches with OSC3 enabled and control off may intentionally become louder or change intervals. The 440 Hz anchor and logarithmic taper are application approximations, not hardware calibration. Audible OSC3 and synthetic OSC3 modulation remain decoupled. The checklist carries separate future source-unification and non-optimized-processor cleanup items; LO, filter/delay/WASM, MIDI policy and warmth changes are excluded.

See the proposal's verification section and retained evidence for the final gate, historical/mutation rejection, native actual-rate rendering and explicit listening/calibration limits.


## LO investigation and PR #31 review follow-ups

Baseline: latest main `ce86b36` after merged PR #31. The [LO proposal](reviews/lo-range-proposal.md) separates original operation/service-manual evidence from the suggested 1/128 application factor, identifies the unchanged unscaled floor's sub-audio support and nominal .1 Hz limitation, and exposes the shared-table synthetic-rate compatibility decision. The [native feasibility probe](reviews/lo-range-owner-probe.mjs) uses a hypothetical getter on the existing owner at actual 44.1/48/96 kHz; it does not implement or validate a production LO mapping. No LO/normal factors, guards, preset settings, modulation implementation, DSP/WASM, processors, MIDI or warmth change here.

The footage-only fixed-mode test passes and rejects omission of `|| rangeChanged` with one behavioral assertion failure / 37 passes and no fixture exceptions. The existing isolated mutation runner includes this follow-up; retained results are in [LO evidence](reviews/lo-range-evidence.json). The outdated `useEnvelopes.ts` comment is corrected, with identical transpiled JavaScript when comments are removed. Full quality gate: **1,027 ordinary tests / 67 files**, no expected failures, **78 DSP/runtime checks**, exact Emscripten 4.0.14 rebuild, production build/distribution/source/notices, lint/CSS/app/test types and six audio/offline checks pass.

AST inspection confirms 36 factory definitions including the development-only starter, 35 production presets, no LO selections, and exactly **Space Mod, Dream Pad and Watery Lead** with enabled off-keyboard OSC3 at nonzero volume. Their PR #31 balance/timbre/modulation/release listening checks remain **pending**; no settings were edited. The proposal records the native harness's two fixed startup waits, existing bounded DOM wait, proposed acknowledgement/routing predicate and delayed/failure test plan; no harness timing change or startup-race fix is claimed. Unused processor cleanup and source-unification work remain separate and deferred. Stop for maintainer approval of LO behavior.


## Approved LO implementation

The maintainer approved the 1/128 application approximation, retained guards/.15625 Hz minimum, independent synthetic 5 Hz LO rate and six-octave saved audible patch change without migration. Production changes are one table entry and one source compatibility expression; `VoiceFrequency`, guards, DSP, normal footage and presets remain untouched. The [implementation record](reviews/lo-range-proposal.md#approved-implementation-and-verification) records the 1,035-test/67-file and 78-DSP-check gate, mutation rejection and long actual-rate native renders. PR #31's range-only test/comment corrections are retained. Startup-harness readiness replacement, the three preset listening checks, source unification and processor cleanup remain deferred.


Approximate LO mapping: [PR #32](https://github.com/stevebarakat/Minimoog/pull/32), implementation `14073c3`, merged as `bf35457`.


## Powered-off MIDI policy after merged PR #32

Baseline `bf35457`: 1,035 application tests / 67 files and 78 DSP/runtime checks. The [policy report](reviews/powered-off-midi-policy.md) traces explicit intent versus initial readiness/browser suspension, repeated notes, source/channel identity and transition races. Admission now rejects only new positive-velocity note-ons while the current context is explicitly off, before modifying physical-key bookkeeping. Existing ownership, cleanup, pending initialization and graph contracts remain intact. Six-range synthetic rates are pinned without changing modulation. PR #32’s older capture versions/reporting gaps and discontinuity limitations are documented; recorder redesign/startup readiness remain deferred. Manual preset listening, physical MIDI/hardware verification and all unrelated release tasks remain pending.

Verification for the powered-off policy: 1,051 ordinary tests / 67 files and 78 DSP/runtime checks; complete gate passed. Production Chromium at actual 44.1/48/96 kHz passes 24 readiness/power scenarios (126 rendered + 24 publication assertions) and nine panic/effects scenarios (48 signal assertions). Historical admission and readiness/suspension mutations are rejected; six-range source-rate mutation coverage is retained. See [measurements](reviews/powered-off-midi-evidence.json).


Powered-off MIDI policy: [PR #33](https://github.com/stevebarakat/Minimoog/pull/33), implementation `1cb8c8a`, merged as `0b27b77`.


## Consolidated Phase 5 closing audit after merged PR #33

Current main: `0b27b77`, 1,051 application tests / 67 files and 78 DSP/runtime checks. The [item-by-item closing audit](reviews/phase-5-closing-audit.md) recommends **PHASE 5 COMPLETE**, pending independent review. This test/fixture/harness/documentation PR passes **1,057 application tests / 67 files**, **86 DSP/runtime checks**, six audio/offline checks and the complete lint/type/build/reproducible-WASM/distribution gate. No production behavior, coefficient, delay, WASM, processor or preset change is included.

The browser-suspension fixture now changes actual mock state and freezes audio time. Rejecting browser-suspended MIDI fails the meaningful C4 ownership assertion. Native off-time admission checks authoritative gate events before waiting for committed UI; the historical pre-policy build fails that assertion. Six focused hook cases plus eight extensions of the existing C tracking matrix close the PR #24 protocol/law/fallback/writer gaps under WASM ownership. Legacy `envelopeRelease.targetCutoff` is not asserted as the authoritative current composition target. [Mutation and native evidence](reviews/phase-5-closing-evidence.json) is retained with reproduction commands in the report.

All native checks use actual 44.1/48/96 kHz: three consecutive source-integration trials (27 rejoin checks total), production MIDI readiness/power and panic, production filter contours/modulation, and 45 long LO/normal factory renders. No current production pitch defect is reproduced. Historical handback intermittence is **not claimed fixed**; new schedule/window diagnostics and strict unchanged bounds support future investigation. Measurement uncertainty remains deferred harness maintenance.

Every original architecture finding is resolved by merged work. Manual preset listening (Space Mod, Dream Pad, Watery Lead), physical MIDI, Firefox/Safari and broader release checks remain open. Release-end filter tracking/listening observations remain unchanged. Coefficient fidelity, delay defects, processor cleanup, source unification, hardware-exact calibration, warmth, startup-readiness replacement and recorder redesign retain their separate destinations; no Phase 6 work begins here.


## Phase 5 final reconciliation after merged PR #34

Phase 5 is complete following independent approval and merged PR #34 (`62656c9`). The closing audit remains the historical evidence at that checkpoint. The [focused unused-processor removal](reviews/unused-filter-processor-removal.md) supersedes its deferred removal item only; optimized executable behavior and LGPL corresponding source remain unchanged. Shared note-event timestamp precision (reported 128–256 frame glide-start offsets), intermittent native filter-composition threshold at 96 kHz, missing `useFilterParameters.ts` competing-writer coverage and PR #25 maintenance follow-ups are explicit non-blocking checklist tasks. None is implemented here. Preset listening moved to Release testing; physical MIDI, Firefox/Safari and custom LO listening remain pending.


### Subsequent independent review after PR #35

The maintainer reports confirmed shared-timestamp scheduling error: approximately **1% of rapid production glide notes started 128 frames apart**, transient pitch differences reached **about four cents**, and final pitch was exact. This supersedes the earlier unresolved-measurement-only classification of OSC3 handback risk; a shared note-event timestamp is the proposed separate correction. Do not attribute every historical trace to this cause without retained captures. No oscillator scheduling change is included in the filter sample-rate proposal.

The independent review also observed a **96 kHz native filter-composition attack-phase ratio of 1.008 in one of seven runs**, failing the required 2% difference. Preserve the threshold and investigate capture/response behavior; no automatic relaxation or claim of a proven contour defect. Chromium offline upgrades succeeded from both then-current main and the legacy pre-PR #7 service worker. These are maintainer-supplied independent-review results, not new runs in this documentation task; exact browser version/rate trace artifacts were not supplied here. Manual listening, physical MIDI and Firefox/Safari remain open. See [Phase 6 proposal](reviews/filter-sample-rate-proposal.md).


## Phase 6 actual-rate filter correction (approved, awaiting independent review)

The [implementation report](reviews/filter-sample-rate-implementation.md) records actual-rate ladder/DC/block-smoothing coefficients, validated atomic WASM initialization and the processor filename rename with unchanged registered identity. The 44.1 kHz static baselines, normalized 0.48 clamp, ladder calibration, cutoff ownership and actual-rate envelope timing remain intact. Full gate: 1,057 application tests / 67 files, 107 DSP/runtime checks and eight offline checks; pinned WASM build is reproducible. Native production response/routing passes at actual 44.1/48/96 kHz; current/legacy real-browser upgrades reject historical URL collisions and pass failed-install rollback, two-window reload and offline filtered audio. Seven mutations/historical variants are rejected.

Historical 96 kHz composition sensitivity is reproduced (one of three, 1.01523 attack ratio); seven corrected runs pass unchanged thresholds. This is not a universal harness-fidelity claim. Shared-timestamp oscillator scheduling remains a separate confirmed defect, unchanged here. No delay, MIDI, source unification, preset or warmth work. Physical MIDI, Firefox/Safari, manual preset/LO listening and subjective resonance/click quality remain outstanding.


## After merged PR #36

Main `6687c31` completes actual-rate filter coefficients and processor rename, independently approved. The retained file is `huovilainen-worklet-processor.js`, registered as `huovilainen-worklet-processor-optimized`; older filenames in prior records are historical. [Independent reviewer measurements/limitations](reviews/pr36-independent-follow-ups.md) include the remaining 96k release-equivalence failure; native measurement reliability remains open. Five smoothing/clamp regressions and isolated mutations pass without DSP changes. [Delay proposal](reviews/delay-buffer-proposal.md) reproduces allocation/index defects and stops before implementation. Manual release tasks remain unchanged.


## Approved delay safety correction after PR #36

The [delay implementation report](reviews/delay-buffer-implementation.md) records actual-rate one-ring allocation, non-negative wrapping and narrow invalid-time rejection with unchanged taps, gain/feedback/bypass/tail semantics. Implementation awaits independent review. Full gate: 1,057 application tests / 67 files, 167 DSP/runtime checks and ten offline checks. Native production echo/lifecycle tests cover actual 44.1/48/96k; current/legacy real-browser upgrades load the new asset offline. The five filter follow-up tests, their mutations, attributed review measurements, native 96k intermittence and stress-bound limitations remain intact. No filter DSP, oscillator scheduling, fallback, constructor processorOptions or preset correction is included. Manual release tasks remain open.


## Phase 6 closed; Phase 7 investigation after merged PR #37

Main `d940cf9`, independent approval of PR #37 (`30a9ac3`) closes Phase 6. [Settings proposal](reviews/settings-validation-proposal.md) attributes the maintainer-supplied independent delay reference/historical/native timing/fallback/upgrade measurements separately from repository evidence. Authorized delay test corrections extend rejection checks beyond the first echo and cover dry/wet mixing; three targeted mutations reject, and all 179 DSP/runtime checks pass. No delay or settings production changes in this investigation. Phase 7 approval is required for validation, fallback/default, migration and URL policy changes. Shared-timestamp scheduling, filter native measurement reliability/stress bounds, deferred harness/sonic work and all manual release tasks remain open.


## Phase 7 A implementation, awaiting independent review

[PR A report](reviews/settings-validation-a-implementation.md) records safe unknown persisted JSON reconstruction, shared finite/range descriptors, runtime stripping, targeted repair/reset and storage failure containment without changing Zustand ownership or DSP. Supported legacy oscillator values remain -12…+12. Gate: 1,105 application tests / 68 files, 179 DSP/runtime checks and ten offline checks; seven mutations reject and production startup/reload checks pass at actual 44.1/48/96 kHz. Phase 6 follow-ups and their attribution remain intact. B/C URL/preset/preference/panel/identity work and all deferred timing/harness/manual release tasks remain open.
