# PR #29: filter cutoff ownership proposal

Historical distribution note: references below to both/two shipped processor interfaces describe the PR #29/#30 checkpoint. PR #35 removed the non-optimized implementation; current main ships only `huovilainen-worklet-processor-optimized.js`. [Sample-rate and rename proposal](filter-sample-rate-proposal.md) awaits approval.

**Superseded distribution status:** The preceding note describes the pre-PR #36
checkpoint. PR #36 implemented the approved sample-rate correction and renamed the
retained file to `huovilainen-worklet-processor.js`; its registered identifier
remains `huovilainen-worklet-processor-optimized`. Only that processor is shipped.
See [merged implementation evidence](filter-sample-rate-implementation.md).
Historical interfaces and measurements below remain unchanged.


Status: architecture and compatibility policy approved by the maintainer. The expanded correction merged in PR #29 as `72d836c` (980 Vitest tests / 66 files, 78 DSP/runtime checks). The investigation below describes historical `347d7e6`; see the implementation evidence appended below. GitHub returned no submitted reviews or inline threads at inspection; this independently investigates the blocking findings supplied in the task, rather than claiming access to an additional Claude review transcript.

## Reproduction and evidence

The blocker is confirmed. The production app at this revision posts `envelopeAttack`, then `cutOff`, then `setEnvelopeActive: false` when the active-note render restarts `useFilterModulation`. This happens with **modWheel=0**, so it is not modulation depth masking the contour. Native Chromium captures at actual 44.1/48/96 kHz measured attack-to-reset gaps of **17.415/16.000/17.333 ms** in the final message capture. These are observations, not fixed deadlines: React commit and native render boundaries vary. The effect restarts on activeKeys, keyboard offset and getModSignal identity, not just when the modulation switch is toggled.

The unchanged optimized worklet and shipped WASM were then rendered from those captured messages in Node's VM, using 128-sample blocks and deterministic 400 Hz + 6 kHz input. Over the 0.5–0.7 s output window:

| Render rate | Actual minus no-attack control, RMS | Reset-suppressed minus no-attack control, RMS |
| --- | ---: | ---: |
| 44.1 kHz | 6.31e-9 | 0.18142 |
| 48 kHz | 2.57e-9 | 0.17561 |
| 96 kHz | 2.34e-9 | 0.15806 |

Thus the reset makes the sustained response effectively identical to omitting the attack. Delaying only the attack by 200 ms restores a later contour in this isolated replay, but leaves modulation ignored while the envelope is active. That diagnostic is not a recommendation to restore a delay. The replay uses real compiled DSP and real worklet handlers, not a mock envelope; it is not a native audio-thread scheduling experiment.

A separate **native production-app audio comparison** uses sawtooth OSC1, a held G4, contour 5, attack 2, sustain 10, modulation enabled and wheel zero. Only the diagnostic MessagePort wrapper suppresses `setEnvelopeActive:false` in the control; production files are identical. After a one-second hold, final-path RMS was:

| Actual sample rate | Reset delivered | Reset suppressed |
| --- | ---: | ---: |
| 44.1 kHz | 0.055922 | 0.071017 |
| 48 kHz | 0.057261 | 0.071121 |
| 96 kHz | 0.064529 | 0.071597 |

This establishes an output difference, not a timbre target or a listener judgment. The deterministic replay establishes the missing-contour cause more precisely than cross-page RMS alone. Full captures, payloads and replay measurements are in [evidence](pr29-filter-cutoff-evidence.json). The retained evidence is from `347d7e6`; the replay helper loads the source/binary relative to its location. To reproduce that historical result, copy the helper and evidence into an archive of `347d7e6` and run it there. Running it against current main demonstrates the corrected DSP instead. Native capture used the existing isolated CDP browser at 9242 and production preview at 5192, capturing all outgoing control messages; original temporary diagnostic drivers were `/tmp/filter-conflict-capture.mjs` and `/tmp/filter-conflict-audio.mjs` and are not durable repository sources; the captured JSON and checked-in replay helper are the retained evidence. Outputs are muted through the existing zero-gain sink; system volume/mute are unchanged. Native MIDI events are simulated. No listening, physical MIDI or Firefox/Safari claims.

## Current writer and lifecycle trace

| Layer/path | Action | Consequence |
| --- | --- | --- |
| `useEnvelopes.ts` → `useFilterEnvelope.ts` | Synchronous owned-note attack/release; context-scoped readiness slot | Correct note-specific start/peak/target payload; `forModulation` is only an annotation. |
| `useFilterParameters.ts` | Resonance; tracked `parameter-update:cutOff` only when modulation is off | Reactive manual cutoff writer, independent of note-envelope events. |
| `useFilterModulation.ts` startup | After 16 ms, untracked base `cutOff`, then `setEnvelopeActive:false` | Cancels the just-started WASM envelope and briefly drops keyboard tracking. |
| Same hook's interval | Every 16 ms, tracked base plus modulation as absolute `cutOff` | Competes with envelope ownership; zero wheel still writes base. |
| Same hook's port listener | Expects to receive the attacks it sent on that same port | Main-side `postMessage` goes to the processor, not back to the sender. The processor emits ready/error/metrics, not envelope echoes; its JS envelope blending is dormant. |
| `useModulationSources.ts` | Shared synthetic OSC3/EG/noise/LFO source | Its stateful, differently timed modulation-source EG is distinct from the audible filter contour. Preserve it; do not silently replace oscillator modulation behavior. |
| Optimized worklet | Legacy and typed handlers immediately forward each message to WASM; no `forModulation` handling | Batching does not resolve ownership or protect an attack from a later deactivation. |
| C `setCutoff` | Always stores manualCutoff; applies target only if envelope inactive | Removing the deactivation alone restores contour but suppresses modulation updates. |
| C `setEnvelopeAttack` / `updateEnvelope` | Activates envelope; writes targetCutoff; internally doubles requested peak | Second owner of the same final target; sustain baseline uses manualCutoff. |
| C `setEnvelopeActive(false)` | Resets phase to idle and target to manualCutoff | Actual contour cancellation. |
| C `setEnvelopeRelease` | Sets phase 0 without clearing envelopeActive | Freezes release and keeps manual/modulation writes gated. |
| C attack→decay transition | Reuses progress=1 after changing segment | One update jumps to sustain before decay resumes. |
| Worklet process / C filter | Time is frameCount/44100; coefficients use fixed 44100; target smoothed once per block | Envelope and coefficient sample-rate defects are separate, even though both use 44100. |

`setEnvelopeCutoff` is another C export capable of writing target while active; the shipped hooks do not call it. At that checkpoint, the two processor variants exposed the legacy control API; `filterSingleton.ts` loads the optimized variant and only publishes it after acknowledgement. Initialization, disposal, error fallback and graph routing must remain. Resonance has a separate legitimate parameter path. No other production hook cutoff senders were found by repository search.

## Approved coherent correction

**Implement immediate attacks and Phase 6 item B (single cutoff owner) together.** Keep the existing WASM envelope engine as the one contour engine, and make its control stage the only writer of the effective cutoff target. The worklet translates distinct control inputs; React sends inputs and gate events, never an already composed final cutoff from a competing modulation loop. No new nodes, ownership ledger, timers or worklet instance are needed.

1. `useFilterEnvelope.ts` retains synchronous, note-specific attack/release and readiness cancellation. An attack atomically establishes its owned-note base/tracking and envelope settings; it never requests an ownership-mode switch.
2. `useFilterParameters.ts` sends base/tracking intent in both modulation modes, plus resonance separately. Base changes must update the baseline under a running contour, not reset or retrigger it. The existing note gate remains authoritative: note messages win over stale rendered activeKeys. Hold the released owner's tracking through release; after idle apply the no-note baseline. The adapter/processor must distinguish parameter edits from note selection and test batched changes explicitly; do not introduce a second held-note ledger.
3. `useFilterModulation.ts` becomes a transport for the current sampled source and bounded depth inputs. Remove its envelope mirror/listener, startup delay, deactivation message and absolute-cutoff loop. Retain the existing 16 ms source-sampling cadence and stateful source calls for this correction; moving all modulation off the main thread is a separate task. Modulation off/zero depth sends zero contribution and cannot change envelope phase. Update the source ref without restarting the sampler on each selected note.
4. The worklet receives base, modulation inputs and ordered gate events separately, applies finite bounds, and forwards them to the same C control state. Legacy cutoff commands must map to **base** updates, never a second final-cutoff bypass; supported active-state commands cannot cancel a contour just because modulation starts. Keep old/new asset protocol synchronized through the existing content-versioned release machinery.
5. In C, refactor the existing absolute-cutoff envelope into one normalized attack/decay/sustain/release state and compose `F = guard(B + D*E + M)`, followed by the existing smoothing/coefficient path. `B` is the project's existing knob + note-tracking mapping; `D` is contour excursion; `E` returns to zero on release; `M` is the independent modulation contribution. Cutoff writes update B or M unconditionally, including while E is active. Only the composer writes targetCutoff. Retire/gate the old direct envelope-cutoff override so it cannot become another writer.

The formula is a proposed compatibility model, not a claim of an established analog-CV specification. The repository's current Hz-domain contour and linear-Hz modulation differ from a hardware exponential cutoff summing junction. An exponential redesign would revoice patches and is not required to fix this conflict.

For the smallest sound-policy change, preserve the existing keyboard law, squared wheel response and static modulation-depth law (`3*B*wheel²`, including its existing contour-knob multiplier) initially. Remove only the dormant dynamic envelope-as-modulation-depth multiplier: activating that previously dead code would add an unapproved second contour influence. At stationary base, calibrate D to retain the old C target peak `2*peakCutoff` and sustain excursion. Keep the hook's knob/time mappings. Whether to remove the static contour-depth coupling or the C ×2 peak boost is a separate sound-design decision, not something to hide in this fix. This compatibility choice was explicitly approved along with the ownership model.

For a concrete compatibility policy, derive M **inside the owner** as `clamp(B + rawModulation, 20, 20000) - B` when modulation is enabled with nonzero depth, and exactly zero otherwise. This preserves the old modulation-only range law without imposing its 20–20000 Hz bound on the independent contour. The final guard retains finite values and the existing DSP coefficient stability clamp; do not introduce a new all-mode 20 kHz ceiling or claim a new sample-rate-safe coefficient design. Base mapping retains its existing 10–32000 Hz bounds; contour peaks retain their existing calibration. There is still only one composed target writer: the clipped modulation-only value is an internal contribution calculation, never a second cutoff command. Boundary interactions and smoothing trajectories must be characterized before implementation is accepted.

Affected production files are `useFilterEnvelope.ts`, `useFilterParameters.ts`, `useFilterModulation.ts`, the optimized worklet and `huovilainenFilterKernel.c`. Synchronize the retained non-optimized processor's supported control protocol as needed; it is shipped/tested even though the app selects the optimized one. Update `src/types/audio.ts` only if the existing envelope contract needs input metadata, and the existing owned-note adapter in `useEnvelopes.ts` only where necessary to supply that metadata. Tests span hook/gate integration, `scripts/filter-runtime.check.mjs` and native production-app control/audio diagnostics. WASM, checksums and any deliberately changed envelope audio fixtures are generated changes, not an excuse to rebaseline static filter sound.

## Demonstrated dependencies and boundaries

- **Real release is required:** a normalized contour must ramp from its current value to zero, reach idle and leave B/M live. Freezing phase 0 reproduces the current gated-update problem. This is the existing Phase 6 release item, included only as a dependency.
- **Attack/decay transition is required:** preserve phase continuity by resetting segment progress/carrying elapsed overshoot when entering decay. Otherwise the combined owner still produces the known sustain jump. This is the existing Phase 6 transition item, included only as a dependency.
- **Use actual sample time for envelope progression:** worklet frameCount/sampleRate must drive the control state so release/attack seconds are meaningful at 48/96 kHz. This does not require retuning the ladder's fixed-rate coefficient formulas in this correction. Full coefficient sample-rate fidelity remains explicitly open and must not be claimed by timing tests.
- **Rebuild WASM/source/checksums and behavioral baselines:** required by changes to C; distinguish intentionally changed envelope fixtures from unchanged static-filter coefficient fixtures. Preserve licensing/source distribution and versioned asset/offline checks.
- **Not dependencies:** delay-buffer repair, oscillator pitch/clipping/modulation redesign, OSC3 drone, LO calibration, MIDI lifecycle, full modulation off-thread migration or a new filter model.

Restoring 200 ms, scheduling 0 ms, retaining a small startup delay, suppressing resets alone, or echoing envelope messages into a second JS envelope does not provide coherent ownership. Do not merge the current removal separately and promise the audio regression will be fixed later.

## Rendered-audio regression strategy

- First keep the captured ordering and deterministic real-WASM failure as a historical reproducer. Test both modulation disabled and enabled with zero wheel: the entire audible contour must match for equivalent stationary inputs, not just the outbound messages.
- Render deterministic multitone or broadband input at 44.1/48/96 kHz with low resonance and unsaturated cutoffs. Measure spectral band energy/transfer over attack, decay, sustain and release. A contour must survive the first 16 ms and a nonzero modulation signal must remain measurable throughout every contour phase. Compare all four base/contour/modulation combinations; none may merely pass because the VCA or output is silent.
- Add independent expected envelope trajectories/phase checkpoints and continuity assertions around attack→decay and release completion, at block boundaries and between them. Assert finite output; separately test knob and keyboard tracking edits during sustain/release and after idle.
- Cover repeated short notes, retriggers during attack/release, overlap/handback, both glide modes, source changes, zero/nonzero wheel edits and modulation toggles during every phase. Do not alter oscillator modulation/source cadence as an accidental dependency.
- Exercise slow/failed filter readiness, release-before-ready, context/node replacement, stale generations and power reuse. Require exactly one contour event per owned gate transition and no restart from parameter updates; check stable nodes/connections.
- Run the same tests against historical main and PR #29, plus mutations that drop resets only, freeze release, ignore modulation while active or restore the transition jump. Message-only tests must not substitute for these rendered assertions.
- Rerun the complete gate and native production-app matrix with all control messages observed, not just envelopeAttack/envelopeRelease. Keep deterministic render comparisons separate from listening/click assessment and physical-device testing.

The two stale native pitch expectations are recorded independently in [the test-only follow-up](pr29-native-pitch-follow-up.md). Do not fix production pitch or mix those changes into this architectural correction.


## Approved implementation and verification

The approved correction replaces target arbitration with one C `composeCutoff` writer. The existing ladder coefficient/filter functions are unchanged. `useFilterParameters` sends raw knob/tracking-switch/contour inputs in both modes, never React activeKeys. Keyboard mapping moves into the same C control state, tested against the existing JS law across negative/positive octaves and all switch combinations. Gate payloads carry the selected note's octave offset; C retains that offset until release completes, then returns to the no-note baseline. React cannot replace it with a stale rendered note. Contour-zero attacks send tracking without starting an audible contour, preserving the previous contour-zero event policy; release still retires prior contour state.

C normalizes E and derives D from the existing calibration. Real release begins at the current E and reaches zero/idle; attack→decay consumes elapsed overshoot without the old sustain jump. At PR #29, the two interfaces used frameCount/sampleRate for control time, including when dispatching commands between process blocks. No new audio node, held-note ledger, envelope engine, global cutoff limit or coefficient retuning is introduced.

Retrigger policy is now explicit: attack starts from the current normalized contour value toward 1, over the existing attack duration. Retriggering a stationary patch is continuous in contour value instead of resetting to base. A changed owned note or base/amount edit can change B or D immediately at the target, through the unchanged coefficient smoothing; this is distinct from resetting E. Attack/decay/sustain times are captured at the gate as before; parameter changes do not manufacture a new gate or restart the contour. Base, tracking-switch and contour-amount inputs update independently. A new release captures the current E and existing decay-as-release knob mapping. No listening/click-quality assertion is made.

`useFilterModulation` retains a 16 ms sampler and the original stateful source calls (including enabled/zero wheel sampling), without restarting on note or source-function changes. Source function publication follows React commit. Wheel changes reuse the last sample, without consuming another noise/EG sample. Modulation toggles/zero wheel change only M. Removing the old 16 ms startup timeout means the first enabled sample is at the first 16 ms interval, rather than the old timeout-plus-interval sequence. The inactive dynamic envelope mirror and dead same-port listener are removed. Oscillator modulation and its distinct synthetic EG/source state are untouched.

Legacy protocol policy: typed and untyped cutoff commands are base inputs; `setEnvelopeCutoff` aliases a base update, never a final-cutoff override. `setEnvelopeActive` is retired as a lifecycle switch (accepted inertly). Only attack/release drive the normalized lifecycle. A legacy absolute-Hz base command explicitly selects legacy base mode until a raw control update; it cannot reset E. At PR #29, the two shipped interfaces implemented the same control protocol and cleared the new control bindings on cleanup; after PR #35 only the optimized interface remains. Read-only C contour/target/phase exports support direct behavioral assertions.

### Evidence

- Vitest: **980 passing tests / 66 files**, no expected failures. The new hook regression checks timer phase, stateful sample counts, held raw-sample reuse on wheel edits, no competing cutoff/deactivation traffic, no stale note updates and cleanup. Existing input/generation/readiness/ownership regressions remain passing.
- DSP/runtime suite: **78 passing tests**. All **28 static-filter scenarios** retain the original deployed baseline file unchanged. The old `envelope` fixture encoded the release freeze/transition jump; `manual-envelope` encoded the retired final-cutoff override/reset. Those two assertions are replaced by independently calculated normalized trajectories, composition/bounds, tracking, legacy protocol and rendered-audio tests. No blanket baseline regeneration occurred.
- Deterministic real-WASM rendering at 44.1/48/96 kHz produces **bit-identical audio** with modulation off versus on at zero wheel. A varying 7 Hz modulation source remains measurable alongside the contour in attack, decay, sustain and release. Tests assert sounding preconditions, finite samples, progression and idle. Both real processor variants separately verify elapsed sample time and typed/legacy inputs at all three rates.
- Targeted mutations are rejected at intended assertions: modulation cancellation **8**, ignored modulation while active **5**, frozen release **35**, attack/decay jump **4**, old 44100 envelope clock **4**. The archived `347d7e6` binary fails **six rendered composition/release assertions**. No fixture TypeError/ReferenceError/LinkError/SyntaxError substitutes for those failures. Reproduce with `node scripts/filter-composition-mutations.mjs /tmp/filter-mutations.json` (Emscripten 4.0.14).
- The complete gate passes ESLint, CSS, app/test TypeScript, the byte-for-byte Emscripten 4.0.14 rebuild, production build, distribution/source/notices and all six versioned-audio/offline checks. The existing native readiness/short-note/handback matrix also passes **18 scenarios / 138 message-and-silence checks**, including 102 synchronous event assertions, on the expanded implementation at actual 44.1/48/96 kHz.
- Native production-app audio: **12 isolated pages**, sequential actual 44.1/48/96 kHz, four spectral windows per page (attack/decay/sustain/release). The fixture meters actual filter output before the VCA so the loudness release cannot hide the filter release. It isolates sawtooth OSC1 with complete URL fields, bypasses older service-worker/browser caches and rejects obsolete control protocols. A documented diagnostic +0.5 modulation input probe isolates the contribution without averaging positive/negative halves together; the real stateful source still runs. The no-contour control suppresses only attacks in instrumentation, preserving depth calibration. No production test hooks or extra production nodes are added.
- Native zero-wheel/off spectral-energy ratios were **0.958–1.081** under the fixed 15% cross-page spectral bound. This is a native signal/phase-presence check, not a sample-exact timing comparison. The deterministic render establishes exact zero-wheel equivalence. In every native phase, adding modulation changes energy by at least **6.2%**, and adding the contour by at least **72.6%**. Three voice sources/three control sources remain, with zero source stops. Raw windows and protocol/resource counts are retained in [implementation evidence](pr29-implementation-evidence.json).

Reproduce native audio against a built preview on 5192 and isolated autoplay-enabled CDP Chromium on 9242:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9242 VOICE_APP_URL=http://127.0.0.1:5192/ node scripts/filter-composition-browser.check.mjs /tmp/filter-native.json
```

The native fixture initially exposed an old cached release and incomplete URL oscillator fields causing beating; those fixture errors were corrected without relaxing the stated assertions. The fixed positive modulation probe avoids cancellation when measuring a mean spectral-energy statistic. Automated envelope/sample timing does not certify the deliberately unchanged fixed-44100 ladder coefficients at other rates, timbre, clicks or listening quality. Physical MIDI, Firefox/Safari, OS interruption and memory/GC remain unverified. The two stale native pitch scripts remain unchanged and tracked separately for a test-only PR.


The merged implementation's test/documentation follow-up is tracked in [PR #28/#29 test-only follow-up](pr28-pr29-test-follow-up.md). That document distinguishes the corrected native pitch expectations, exact factory-fixture coverage and remaining listening/release-end tracking observations from these historical implementation results.
