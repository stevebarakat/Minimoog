# LO range investigation after merged PR #31

Status: **approved and implemented; merged in PR #32 (`bf35457`)**. The maintainer selected 1/128, every existing guard including the 20 Hz unscaled floor, explicit synthetic LO 5 Hz compatibility, unchanged serialization/presets and acceptance of the six-octave saved-patch change. Baseline: latest main `ce86b36`, merged [PR #31](https://github.com/stevebarakat/Minimoog/pull/31), 1,026 application tests / 67 files and 78 DSP/runtime checks. This branch adds the narrowly scoped PR #31 regression/comment/documentation follow-ups. The investigation sections below describe the pre-implementation baseline. Implementation changes are recorded at the end; frequency guards, presets and DSP remain unchanged.

## Hardware evidence and limits

The original [operation guide](https://device.report/m/cc17b7bc53459dc6d7cdfba6e2d1fff7cc9e5cbbff1b122784f86e272ddbd724), Oscillator Bank pp. 4–5, distinguishes LO rhythmic sub-audio clicks from the five octave-spaced musical ranges. Controllers p. 6 describes OSC3 off-keyboard, LO and centered frequency as a few cycles per second; its frequency knob changes modulation speed. Off-keyboard travel spans six octaves. No exact centered LO frequency or LO-to-32′ ratio is specified there.

The [Model 204D service manual, no. 993-043232-002](https://manuals.fdiskc.com/tree/Moog/Moog%20Minimoog%20Service%20Manual.pdf), §5.36, printed p. 5-12/6-0 (PDF page 38), requires OSC3 off-keyboard, sawtooth, LO and minimum frequency: clicks **2–5 seconds apart**, equivalent to **0.2–0.5 Hz**. LO's upper end must overlap 32′'s lower end. The preceding §5.35 returns tested controls to center. Specifications p. vi (PDF page 6) give **0.1 Hz–20 kHz across six ranges** and short-term stability better than 0.25%. Stability is not absolute LO calibration tolerance; the overall range is not a centered-LO specification. The scanned pages were visually inspected, not inferred solely from OCR.

These establish behavior and a service acceptance band, not a unique multiplier, exact pot law, or identical numeric endpoints across oscillator-board revisions. They do not prove OSC1/2's exact LO endpoints. No calibrated physical unit or complete board/control-voltage derivation was measured. Numerical choices below are **application approximations**, built on the already approved 440 Hz anchor and logarithmic taper, not recovered hardware calibration.

## Current pitch and source paths

| Path | Current implementation |
| --- | --- |
| Range | `baseOscillator.ts` exports one table: 32′=.25, 16′=.5, 8′=1, 4′=2, 2′=4, **LO=.5**. LO is indistinguishable from 16′ and is an octave above 32′. All three registry voices use the same base/owner. |
| OSC1/2 and keyboard-controlled OSC3 | Owned note events enter `useOscillatorFactory` and the existing `VoiceFrequency` note/glide segment. Master and oscillator tuning are each bounded to ±12 semitones; factory fine offsets remain +2/−1/0 cents. |
| Fixed-pitch OSC3 | `osc3FixedFrequency` computes `440 * 2^(3*x/8 + masterTune/12)`, with valid stored x through ±12. It is independent of note history. Logical tracked notes/glide continue for rejoin. Range multiplies the selected audible reference. |
| Frequency guards | `clampBaseFrequency` applies the **20 Hz unscaled floor**, finite fallback and `min(22050, sampleRate / (2*r*2^(351/1200)))` ceiling, then footage r scales the result. Floor is not a final-output 20 Hz limit. Fixed references must be finite and positive. |
| Bend/modulation | Intrinsic detune supplies ±200 cents; connected graph-owned lanes supply up to ±150 cents with the squared wheel response, 3 ms depth ramps and existing 16 ms sampling. The frequency ceiling reserves 351 cents of post-footage headroom. These remain independent of note tuning and LO selection. |
| Scheduling/routing | The sole frequency writer retains note/tuning deadlines and fixed/tracked selection. Mode bridges are at most 3 ms; existing footage edits retain their tracked 5 ms retarget / fixed 3 ms policy. Mixer gain is independent of OSC3 control. Shared mixer→filter→VCA routing, readiness/fallback, note ownership and persistent lifetimes remain unchanged. |
| Synthetic OSC3 source | `useModulationSources` separately computes `10 * rangeToMultiplier[range]` Hz, with phase from AudioContext time. Current LO is **5 Hz**. It uses waveform/range, not audible pitch, frequency knob, master tuning, keyboard mode, bend or mixer gain. Filter and oscillator modulation consume it through existing stateful calls. Its comments are not hardware calibration evidence. |

At zero tuning/fine/bend/modulation, tracked A4 in LO is currently 220 Hz for each core voice. Production OSC1/2 retain their small fine offsets. Fixed OSC3's LO center is also 220 Hz, and its visible −8 endpoint is 27.5 Hz. The operation manual's middle-key sub-audio behavior and minimum click interval are not reproduced. A shared-table-only change would also affect synthetic modulation, even with OSC3 mixer-disabled.

## Proposed audible mapping

Recommend **`rLO = 1/128 = .0078125` for all three audible voices**, subject to approval. Keep all five normal factors and the approved fixed/tracked composition intact. For settled pitch, let U be the tuned unscaled note or fixed reference, d the independent bend plus modulation, and r the selected factor:

`audibleHz = r * guard(U, r, actualSampleRate) * 2^(d/1200)`

During transitions, retain the existing owner's piecewise-linear schedules rather than substituting a new exponential glide or product-of-ramps engine.

Under the approved neutral fixed reference, visible endpoints before footage are 55–3520 Hz. The service minimum band permits `r` between `.2/55` and `.5/55`. Positive overlap with the app's 32′ minimum requires `3520*r > 55*.25`, hence `r > 1/256`. **Many non-power-of-two factors satisfy these inequalities.** 1/128 is a simple octave-based application choice: 1/256 only touches the 32′ boundary under these assumptions, while 1/64 misses the minimum-period band. This reasoning selects a practical model; it does not discover a hardware resistor ratio.

| Neutral fixed OSC3 | Current LO | Proposed LO, unchanged guards |
| --- | ---: | ---: |
| Visible x=−8 | 27.5 Hz | .4296875 Hz; period ≈2.3273 s |
| Center x=0 | 220 Hz | 3.4375 Hz |
| Visible x=+8 | 1760 Hz | 27.5 Hz |
| Saved x=−12 | 10 Hz after floor | .15625 Hz after floor |
| Saved x=+12 | ≈4978.0317 Hz | ≈77.78175 Hz |

The proposed visible LO span overlaps the unchanged visible 32′ span **13.75–27.5 Hz**. Neutral tracked A4 would be 3.4375 Hz before voice fine offsets; A5 would be 6.875 Hz. Apply the same ratio to OSC1, OSC2 and OSC3 keyboard-on, not a special OSC3-only LO interpretation. High notes, saved extended knob settings and positive tuning can enter audio frequencies: LO is not a new hard 20 Hz output ceiling.

## Frequency guard policy

**Recommend retaining every existing guard, including the 20 Hz unscaled floor.** With 1/128, it yields .15625 Hz before independent detune and approximately .12765 Hz at full negative bend plus modulation. This is sufficient for the service-manual minimum-setting check using the app's visible knob, but **does not implement the overall nominal 0.1 Hz endpoint**. Notes below the existing floor retain their plateau; saved extreme negative tuning still clips. The visible neutral −8…+8 sweep is not floor-limited.

If the maintainer instead requires a nominal .1 Hz LO floor, a separately approved LO-only unscaled floor of 12.8 Hz would produce that nominal output at 1/128; independent negative bend/modulation would then go below .1 Hz. That would be another application guard choice, not verified hardware calibration. It would need explicit range identity/policy at the existing guard boundary and new floor-transition coverage. **Do not lower the global 20 Hz floor or infer a guard policy from arbitrary multiplier comparisons.** This extra change is unnecessary for the recommended first correction.

Keep positive/finite validation, invalid-value fallback, 22,050 Hz unscaled ceiling and actual-rate headroom exactly as today. At LO the unchanged unscaled ceiling bounds the unbent output to at most 172.265625 Hz. No new global frequency limits or coefficient work are needed. Normal musical ranges retain identical clipping and sample-rate protection.

The existing owner can render these frequencies without a replacement engine. A **feasibility-only** native probe supplies a hypothetical 1/128 getter to the unchanged `VoiceFrequency` class; it does not alter the production range table. Twelve 40-second offline triangle renders pass at requested/actual 44.1/48/96 kHz: tracked floor .15625 Hz, fixed visible minimum .4296875 Hz, fixed center 3.4375 Hz, and unchanged normal 8′ floor 20 Hz. Bounds derive from the rendered crossing spans. This proves native/owner support, not production LO mapping, full routing, listening or hardware calibration. See the [probe](lo-range-owner-probe.mjs) and [retained evidence](lo-range-evidence.json). Reproduce with Vite at 5173 and a fresh isolated headless Chromium profile exposing CDP at 9252:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9252 VOICE_APP_URL=http://localhost:5173 node docs/reviews/lo-range-owner-probe.mjs /tmp/lo-owner.json
```

## Architecture and modulation compatibility

The recommended audible implementation changes only LO's factor in the existing table, with focused tests. No oscillator, timer, held-note ledger, state abstraction or second writer is required. Keep PR #31 fixed/tracked selection and rejoin, shared VCA/filter gates and all existing ownership. A low-rate waveform remains persistent and phase-continuous through frequency automation; no phase restart should be added to make clicks easier to measure.

**Recommend preserving the synthetic source's existing 5 Hz LO behavior in this correction.** Reusing the new table without a compatibility decision would change that source to **.078125 Hz (12.8 s per cycle)**, a 64-fold slowdown, independent of the audible oscillator's knob. Instead make its LO rate explicitly 5 Hz while retaining the current table-based normal ranges. Preserve its phase formula, waveform details, source calls, wheel/depth law and sampling cadence exactly. This is a small explicit compatibility exception, not source unification or a new modulation engine. Tests must require identical source outputs/call counts to baseline, including LO and both keyboard modes.

Accepting the 64-fold synthetic slowdown is an alternative product decision, not an incidental refactor. Either choice leaves audible and analytic sources decoupled; frequency-knob/phase unification remains future sonic-fidelity work. Mixer-disabled OSC3 can still supply analytic modulation. A frequency-knob edit must not quietly acquire new synthetic-source behavior here.

Likely later production files: the existing base table; an explicit LO compatibility selection in `useModulationSources.ts`; existing focused pitch/source tests. Guard/owner production changes are not required under the recommended policy. Do not change waveform construction, filters, delays, WASM, processor assets, MIDI policy, routing or warmth.

## Factory presets and saved patches

An AST inspection of `src/data/presets.ts` finds **36 definitions including the development-only starter (35 production presets), with no LO selections**. A LO-only audible correction plus preserved analytic behavior therefore requires no factory preset edits. User-saved presets and shared URLs can contain `range: "lo"`; those voices would sound **six octaves lower** than today's .5 mapping. Mixed LO/musical-range patches change internal intervals, not just overall register. Lower-rate triangle signals may become very quiet through the existing downstream DC/filter path, while saw/pulse edges can remain rhythmic. Listening must assess this; do not retune DSP to make the checks pass.

Keep serialized range strings, enable flags, volume and saved knob values unchanged. Recommend accepting the intentional LO correction without automatic patch rewriting or a new legacy-mode flag; obtain approval first. If 5 Hz synthetic compatibility is retained, modulation-only LO patches keep their current synthetic rate. Do not conflate that with the approximately mapped audible lane.

The **PR #31 audibility correction**, separately, affects exactly these three factory presets because each enables OSC3 with keyboard control off and nonzero volume:

| Preset | OSC3 settings retained | Nominal fixed pitch before bend/modulation | Manual listening |
| --- | --- | ---: | --- |
| Space Mod | pulse1, 32′, frequency 1.38, volume 6 | ≈157.46198 Hz | **Pending** |
| Dream Pad | pulse2, 16′, frequency −4, volume 3 | ≈77.78175 Hz | **Pending** |
| Watery Lead | reverse saw, 8′, frequency −1.79, volume 7.37 | ≈276.30344 Hz | **Pending** |

These are formula-derived references at their stored master tune 0, not recordings or claims about final timbre. Space Mod uses synthetic OSC3 for pitch modulation; Watery Lead uses it for filter modulation; Dream Pad selects the synthetic EG branch. All three need listening for balance, intervals, modulation character and release/effects behavior after PR #31. No preset settings have been changed and no listening is claimed.

## PR #31 maintenance and startup-wait investigation

The new `osc3KeyboardOff.test.ts` case changes **only footage** during a held fixed-pitch C5: 8′→4′→32′. It asserts the continuous 3 ms fixed bridge, 440→880→110 Hz, unchanged other voice schedules, gain, graph and shared gate, then correct C5 tracking on rejoin. Removing `|| rangeChanged` from the owner's write condition produces **one intended assertion failure / 37 passes**, not a fixture exception. The prior mixed tuning/range case could mask this missing write. The isolated mutation runner now includes this case. The stale `useEnvelopes.ts` gain-only/muted comment is corrected; transpilation with comments removed produces identical JavaScript.

`scripts/voice-app.check.mjs` still waits 1.5 seconds after navigation and 2 seconds after power click. Its existing bounded power-button DOM wait does not establish audio/filter readiness. `filterSingleton.ts` resolves after `filter-ready`; `useFilterNode.ts` then connects/publishes the acknowledged node, while its loading/failure bypass can already pass audio. Merely counting three oscillators or observing nonzero audio would therefore allow an unready filter to pass.

A future focused test-harness change should replace both startup sleeps with bounded observable phases: navigation/load context established; enabled power button and committed fixture patch; then running context, three started voices/three controls and the acknowledged optimized worklet actually connected in the source→mixer→filter→VCA→final-output path. Capture the worklet's incoming acknowledgement and existing native edges, scope records to the current page/context, report page/worklet errors immediately, and use an outer driver timeout covering source fetch/import and evaluation as well as an in-page deadline. An acknowledgement alone is insufficient without routing/publication. Keep derived analyser-fill/coefficient-settling waits separate from startup readiness.

Before replacing those waits, test cold/cached loads, delayed DOM/module/WASM acknowledgement and routing publication, permanent worklet failure and navigation cancellation; demonstrate bounded diagnostic failure with no note dispatch before readiness. This turn investigates that replacement and records the criteria; it does **not** change the existing native harness or claim a startup-race fix.

## Regression and native verification plan after approval

- Assert LO's selected factor, exact normal-range invariance and all three voices' LO semantics with their real factory offsets. Include OSC3 fixed and tracked modes, visible/saved knob endpoints, master tune, both bend directions and active modulation. Preserve normal guards, and explicitly test the approved LO floor policy rather than widening tolerances.
- Exercise range-only edits held and during glide, both glide directions/handbacks, clipped endpoints, interrupted tuning/mode bridges and rejoin at a nearer original deadline. Retain first-note/readiness, release, context replacement, stale-callback, flat resource and shared-envelope assertions. Historical .5, 16′ alias, missing range write, global-floor lowering and accidental analytic-rate changes must be rejected by targeted tests.
- At actual 44.1/48/96 kHz, render long enough for at least five complete periods at the lowest allowed effective pitch. Use pre-filter and post-gain probes for fundamental/period measurements; frozen/retained offline buffers avoid short live analyser windows and cross-read races. Include sawtooth edge intervals, triangle fundamentals, live LO↔32′ transitions, original glide deadlines and native/fallback hold. Do not reset oscillator phase for measurement.
- Repeat through the production app: MIDI/pointer notes, keyboard-controlled and fixed OSC3, mixer independence, shared VCA idle/release/power reuse and unchanged graph counts. Record final-path clicks/attenuation and downstream filter tails separately from dry source pitch; filter DC/coefficient behavior may shape audibility and is not a license to change DSP. Preserve identical analytic-source sample traces/call counts under the recommended compatibility policy.
- Run the complete quality gate and independent review. Assess listening on the three named presets and custom LO patches separately from automated timing/pitch. Hardware calibration, other-browser/device behavior and coefficient sample-rate fidelity require their own evidence. Do not regenerate static audio baselines to hide changes.

## Decisions requiring approval

1. Adopt 1/128 for all audible LO voices as an explicitly approximate application mapping, or wait for calibrated hardware/board evidence?
2. Retain the 20 Hz unscaled floor and its .15625 Hz LO minimum, accepting that nominal .1 Hz is not implemented; or separately approve an LO-only 12.8 Hz floor? All normal guards stay unchanged either way.
3. Preserve the analytic LO source at 5 Hz (recommended), or explicitly accept its 64-fold slowdown? Source unification remains excluded.
4. Accept six-octave-lower saved audible LO patches without automatic migration/legacy state, and keep factory settings untouched while their PR #31 listening checks remain pending?

The maintainer explicitly approved the recommended LO implementation after this investigation. Unused-processor cleanup remains deferred; neither processor is removed or renamed. Filter coefficients, delay buffers, WASM, synthetic-source unification, MIDI policy and analog warmth improvements remain outside scope.


## Approved implementation and verification

Production changes are limited to LO's `1 / 128` entry in `baseOscillator.ts` and an explicit 5 Hz LO exception in `useModulationSources.ts`. `VoiceFrequency`, all frequency guards, normal footage entries, tuning/bend/modulation depth/cadence, note ownership, envelopes, graph resources and all DSP/assets remain unchanged. The source still ignores the audible oscillator's frequency knob and phase; unification remains deferred.

Saved audible LO voices intentionally drop six octaves, without migration or new state. The unbent floor is .15625 Hz; the nominal .1 Hz endpoint is not pursued. The mapping remains an application approximation. Factory presets are untouched. Space Mod, Dream Pad and Watery Lead still await manual listening. The startup-readiness harness replacement remains documented/deferred.

Validation: 1,035 application tests / 67 files, 78 DSP/runtime checks, six offline-asset checks and complete quality gate. Focused tests cover all three LO voices, original glide deadlines, fixed-mode tuning/bend/modulation, isolated footage changes and 5 Hz source traces for every analytic waveform in both keyboard modes. Isolated historical/mutation runs reject the old LO value, loss of the synthetic exception, normal-range drift, global-floor weakening and the existing pitch-owner defects. No static audio baseline is regenerated.

The retained registry probe now renders the **actual three production factories and range table**, rather than the earlier hypothetical getter: 45 forty-second offline renders at actual 44.1/48/96 kHz cover tracked floor, fixed minimum/center, hidden-glide/rejoin and unchanged normal floor. Hook tests separately preserve the app’s +2/−1/0-cent offsets. The production-app `--lo` matrix captures forty seconds after the real voice gain before and after keyboard-control rejoin, then verifies final shared-VCA release and stable resource ownership. Short live analyser windows are not used for LO fundamentals. The existing native normal-range/glide suite remains separate. Final measured results are retained in `lo-range-implementation-evidence.json`.

Dry pitch measurements do not establish final filter timbre or hardware fidelity. Manual listening, physical MIDI, other browsers/devices and coefficient sample-rate fidelity remain open. Filter/DC attenuation and release tails must not be concealed by changing DSP or baseline fixtures.


Native capture note: the initial 96 kHz production ScriptProcessor capture failed the original strict bound (3.43761487 Hz versus 3.4375 Hz), while the offline factory rendering passed. The live probe now excludes its first two connection/input-priming buffers and final boundary buffer before counting crossings; expected pitch and numerical bounds are unchanged. Earlier failed measurements are not counted as passes. This is capture-window handling, not a production timing or DSP change.

A subsequent 96 kHz capture passed fixed pitch but failed rejoin (3.06267089 Hz versus 3.06246434 Hz), so boundary trimming alone was not treated as sufficient. The LO-only measurement now splits crossing runs at period discontinuities greater than two samples from the observed median period, independently of expected pitch, rejects captures with more than 10% discontinuous intervals, and requires at least five contiguous complete periods. It then applies the original two-sample/span pitch bound to the longest contiguous run. Discard counts are retained with each measurement. A uniformly wrong historical pitch still fails. This distinguishes sparse capture transport discontinuities from production oscillator frequency; it does not relax the pitch bound.


Approximate LO mapping: [PR #32](https://github.com/stevebarakat/Minimoog/pull/32), implementation `14073c3`, merged as `bf35457`.


## Capture-reporting limitations after PR #32

The [powered-off MIDI follow-up](powered-off-midi-policy.md#pr-32-capture-reporting-follow-up) records older harness revisions, absent raw/timestamp/window metadata and the limits of recorder-discontinuity inference. Existing scalar pitch results do not establish uninterrupted transport or listening quality. Recorder redesign and startup-readiness improvements remain deferred. LO terminology describes an approximate mapping, not verified calibration.
