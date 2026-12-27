# Phase 5 closing audit

Final disposition: independently approved and merged in PR #34 (`62656c9`); Phase 5 complete. The following evidence is the original closing checkpoint, not a claim that subsequent maintenance or release verification is complete.

Date: 2026-12-27. Baseline: latest `main` at `0b27b77`, merged [PR #33](https://github.com/stevebarakat/Minimoog/pull/33). Recommendation: **PHASE 5 COMPLETE**, subject to independent review of this closing PR. This closes the automated voices/input work, not release qualification or the outstanding listening/browser/hardware matrix. No production defect was reproduced in this bounded audit; no production behavior, DSP, preset or distribution artifact changes are proposed.

## Baseline and current validation

Merged main has **1,051 application tests / 67 files** and **78 DSP/runtime checks**. This PR has **1,057 application tests / 67 files**, no expected failures, and **86 DSP/runtime checks**. Six focused hook cases and eight extensions of the existing DSP tracking matrix account for the increases. Existing numerical tolerances and static audio baselines are unchanged.

The complete quality gate passes: ESLint, Stylelint check, application and test TypeScript checks, Vitest, reproducible Emscripten **4.0.14** WASM byte comparison, DSP/runtime checks, production build, filter distribution/source/license/build-instruction validation and **six audio/offline asset checks**. Configuration type checking remains the pre-existing Phase 9 task; it is not part of this gate.

[Retained measurements and mutation outcomes](phase-5-closing-evidence.json) distinguish source-hook/registry rendering from production-app routing. Native runs use Chrome for Testing **143.0.7499.4** on macOS, with requested **and actual** context rates 44,100, 48,000 and 96,000 Hz. Instrumented outputs are muted at the test sink; no listening result is inferred.

| Existing native check | Closing result | What it verifies |
| --- | --- | --- |
| `scripts/voice-browser.check.mjs`, three complete consecutive trials | Each: 57 rendered pitch cases, nine OSC3 activation/handback cases, 12 fixed/tracked schedule cases, six native/fallback hold renders and three graph-lifetime cases | Live tuning, bend, footage, glide/deadlines, mode rejoin, modulation lanes, exact VCA idle, graph replacement/teardown |
| `scripts/midi-readiness.check.mjs`, production build | 24 scenarios; 126 rendered assertions plus 24 publication assertions | Initial readiness, early release, source handback, replacement/disconnect, power reuse/release retirement and explicit off-time admission |
| Same script `--panic`, production build | Nine scenarios; 48 signal assertions | Channel/device isolation, CC120/CC123, survivor handback and deliberately retained shared effects tails |
| `scripts/filter-composition-browser.check.mjs`, production build | 12 captures: four modes at each actual rate | Attack/decay/sustain/release, zero-wheel contour equivalence, measurable simultaneous contour/modulation, finite output and stable three-voice/three-control resources |
| `docs/reviews/lo-range-owner-probe.mjs` | 45 production-factory renders, **40 seconds each** | All three voices: approximate LO floor, fixed anchor/minimum, tracked glide rejoin and unchanged normal 8′ floor |

These are complementary, established tests, not an exhaustive Cartesian product of every control. The filter browser probe deliberately supplies a deterministic modulation input to isolate composition; existing hook tests cover the real source sampling behavior. Production MIDI uses simulated ports, not physical devices. No recorder or startup-readiness redesign is included.

## Every Phase 5 checklist item

“Completed” refers to the current implementation and automated contract; historical per-PR counts remain historical in their original records.

| Checklist item | Classification and evidence |
| --- | --- |
| Regression tests before refactor | Completed, PR #14; original six failures are ordinary passing tests. |
| Three persistent oscillators | Completed, PR #15; lifetime suite and native graph counters remain flat across notes/power reuse, then retire on teardown. |
| No oscillator stop on release | Completed; shared VCA reaches exact zero, sources continue, interrupted automation native/fallback cases pass. |
| Remove 5/10/15 ms handover delays | Completed; synchronous ordered gate; short-press/readiness tests retained. The separate 200 ms filter delay was subsequently removed by PR #29. |
| Dispose graph-owned resources | Completed; context-generation replacement, StrictMode and stale callback tests; native live sources/controls zero after teardown. |
| Physical QWERTY ownership | Completed, PR #17; repeat/overlap/focus/Escape/blur tests retain MIDI/pointer owners. |
| Owned-note filter tracking | Completed, PR #24, now interpreted through PR #29's WASM owner; exact octaves, handback/readiness and current composition tests pass. |
| Early MIDI and lifetime ownership | Completed, PR #25; initial pending ownership, early release, replacement, port identity/channel and disconnect tests/native checks pass. |
| Explicit powered-off MIDI admission | Completed, merged PR #33; off-time notes are ignored, cleanup drains existing owners, initialization/browser suspension remain distinct. Corrected fixture and strengthened native assertion below. |
| PR #24 tracking regression gaps | Completed/reconciled below against the supported WASM protocol; no obsolete React cutoff authority asserted. |
| Intermittent native OSC3 handback measurement | Investigation completed below. No pitch defect reproduced; historical measurement uncertainty explicitly deferred to harness maintenance, not claimed fixed. |
| Immediate filter attack/single cutoff owner | Completed, PR #29; WASM `guard(B + D*E + M)`, current-value release, continuous attack/decay and actual envelope sample time. Native and DSP composition checks pass. |
| Normal footage multipliers | Completed, PR #28; 32′/16′/8′/4′/2′ = 1/4, 1/2, 1, 2, 4. Existing held-note/glide/range tests and native pitch cases retained. |
| Bend/modulation/live tuning composition | Completed, PR #22; `VoiceFrequency` owns base/glide/tuning, intrinsic detune bend plus graph-owned modulation lanes. Deadlines and 3 ms depth transitions retained. |
| OSC3 held-note join | Completed, PR #23, superseded mechanism in PR #31; rejoin current logical tracked trajectory without shared envelope retrigger. |
| OSC3 keyboard-off pitch/mixer independence | Completed, PR #31; fixed/tracked selection within the same owner; enabled mixer can sound either mode through shared VCA/filter. Footage-only fixed edit regression retained. |
| MIDI panic/disconnect | Completed, PRs #25/#27; native isolation/handback/tails pass. Physical-device verification remains a release task. |
| Malformed oscillator-volume URLs | Completed, PR #26; invalid values default to 5, valid zero retained, gains finite. Existing cases pass. |
| Non-blocking PR #25 follow-ups | Explicitly deferred maintenance: listener cleanup coverage, retry/reset/late rejection coverage, memo generation identity and single-instrument shared-store assumptions. No demonstrated production failure in this audit. |
| Approximate sub-audio LO | Completed, PR #32; audible 1/128, unchanged 20 Hz unscaled floor, independent synthetic LO 5 Hz. Long native renders pass; hardware-exact calibration remains deferred. |
| Space Mod, Dream Pad, Watery Lead listening | Explicitly deferred **release listening**; all three pending, settings unchanged. No production preset selects LO. |
| Native fixed startup waits | Explicitly deferred harness maintenance under the existing proposal; no readiness replacement or startup-race fix claimed. |

### Original nine persistent-voice findings

| Original finding | Resolution/current contract |
| --- | --- |
| #1 First VCA attack reads stale getter | PR #19; first-note/short-press regression passes. |
| #2 Bend interrupts glide timeline | PR #22; independent pitch composition, preserved trajectory/deadline; native pitch cases pass. |
| #3 Modulation depth suppresses signal | PR #22; graph-owned ramps and preserved sampling; hook/lane/native cases pass. |
| #4 OSC3 activation misses held pitch | PRs #23/#31; current tracked trajectory rejoin, native and exact schedule checks pass. |
| #5 Filter attack gets stale note | PRs #24/#29; gate owns note events, C owns effective cutoff; strengthened protocol/DSP checks pass. |
| #6 URL volume can create invalid gain | PR #26; decoder containment regressions pass. |
| #7 Released tail revives after power cycle | PR #20; tail retired but legitimate held owners retained; native power-policy/reuse checks pass. |
| #8 Pre-ready MIDI ownership lost | PR #25; generation-scoped readiness retains still-held owner only; native early-release/held cases pass. |
| #9 Tuning only takes effect on wheel event | PR #22; immediate live controls with glide continuity; native pitch cases pass. |

## Regression corrections and rejection evidence

### Browser suspension is not explicit power-off

The local suspension fixture previously returned resolved suspend/resume promises without changing mocked `AudioContext.state`. It now sets `suspended`/`running`, dispatches `statechange`, checks state and verifies that mock audio time stays frozen while suspended. The ownership assertion then requires C4 from a new MIDI note during browser suspension. Explicit off/on intent remains a separate part of the same test.

The isolated `reject-browser-suspension` mutation substitutes context suspension for explicit power intent in admission. It fails the corrected assertion with **expected C4, received null**, not a fixture error. Five tests fail / 97 pass in the 102-case MIDI file, including this named case. No global mock or production lifecycle changes are needed.

### Native off-time owner assertion

The native power-policy check now captures the authoritative filter-event count before repeated/multi-device off-time note-ons and asserts it stays unchanged **synchronously**. It also waits two animation frames before asserting the published held owner. This prevents the pre-render C4 UI from falsely proving admission was rejected. Existing post-resume pitch/release assertions remain.

The same corrected driver against isolated historical **`bf35457`** at actual 48 kHz fails exactly at **“off-time note-ons emit no authoritative gate events”**. The corrected production build passes at all three rates. An initial historical invocation before its preview was reachable timed out and was excluded; only the subsequent assertion failure counts as rejection evidence.

### PR #24 gaps under current cutoff ownership

1. **Release target:** `envelopeRelease.targetCutoff` is a supported legacy payload, but is no longer the authoritative effective target while current `filterControls` composition is enabled. C retains the released note's `keyOctaves` until idle, then clears it. Asserting a React-computed release cutoff as the current owner would enshrine the obsolete contract. Existing DSP tracking tests already assert the effective release cutoff, parameter edits and idle reset.
2. **Tracking law/note parsing:** six hook cases cover owned F#2/C4/C#4/C6 octaves plus omitted-note C#4/null fallback. The existing C matrix gains -1.5 and 1/12 octaves at all four switch weights (eight cases), alongside its original low/high notes, active contour edits, release and idle assertions. The expected law remains independently calculated in the existing runtime test, with unchanged tolerances.
3. **No competing attack writer:** attack+release must emit exactly the two lifecycle messages, exact attack `noteOctaves`, and no controls/cutoff/tracking/parameter writer. Injecting an extra cutoff message fails all four new owned-note cases and seven established message-count/protocol cases.
4. **No-note fallback:** zero-contour attack uses the supported `noteTracking` message with current rendered-note octaves or zero, rather than silently retaining the previous note.

`node scripts/phase5-closing-mutations.mjs <output.json>` archives baseline `0b27b77`, overlays the corrected fixtures and runs isolated mutations without altering the working tree. Zeroing owned octaves rejects five cases / 38 pass; removing the rendered-note fallback rejects one / 42 pass; adding the competing cutoff writer rejects 11 / 32 pass (including all four new owned-note cases). Failures are assertion failures, with syntax/reference/type fixture exceptions rejected by the runner. Existing PR #29 composition/release historical rejection remains recorded in its approved implementation evidence; no DSP behavior is changed here.

## OSC3 handback investigation

The historical review reported failures up to roughly 3.7 cents at 44.1/48 kHz on both earlier main and the PR #24 branch. Those runs did not establish a production cause. The current owner and mode policy have since changed in PR #31. This audit traces the current logical glide, 3 ms rejoin bridge, independent bend/tuning/modulation and common suspend-boundary analyser capture; it does not infer present correctness solely from the historical code.

Three complete consecutive current runs give **27/27 activation/handback measurements within the existing bounds** across all rates. Maximum absolute errors per trial: **0.27830, 0.51071 and 0.37788 cents**; maximum error/bound ratio across all trials is **0.219**. All 36 fixed/tracked native/fallback trajectory cases also pass, including near-deadline joins. No numerical tolerance, measurement duration or scheduling behavior was loosened.

The harness now retains both zero-crossing windows (frequency, midpoint and sample-span-derived bound), suspend time and each intrinsic frequency schedule value. The audio ratio intentionally includes bend/modulation, so intrinsic values are diagnostics, not substituted pitch assertions. The existing pair bound includes finite-window quantization and the recorded midpoint-skew allowance. Successful records now retain these additional diagnostics; the existing assertion failure already includes both measured windows and error. They provide comparison evidence for future failure investigation without redesigning recording.

**Conclusion:** no actual pitch defect reproduced; there is insufficient evidence to attribute all historical intermittence to measurement instability or to declare it fixed. Keep the historical measurement risk open in harness maintenance. A fresh bound violation with schedule/window diagnostics must be investigated before accepting that run; retries are not a pass policy. Preliminary interrupted runs were excluded, and the reported three complete trials were consecutive after source edits stopped.

## Deferred destinations and limitations

- **Phase 6 DSP:** fixed-44.1k filter coefficient fidelity and delay-buffer/index defects; these remain separate from verified actual-rate envelope timing. No coefficient, delay or WASM change here. Retained static baselines do not establish listening fidelity at all rates.
- **Separate maintenance:** unused non-optimized processor removal (with consumer/distribution/license/offline checks), native startup-readiness replacement, historical handback measurement uncertainty, recorder discontinuities/reporting improvements and non-blocking PR #25 test/lifetime follow-ups.
- **Future sonic fidelity:** audible/synthetic OSC3 unification (knob/phase), hardware-exact footage/LO/OSC3 calibration and analog warmth. Current 440 Hz anchor, logarithmic fixed-knob taper and LO factor are explicit application approximations. Synthetic six-range rates remain unchanged.
- **Release verification:** manual Space Mod/Dream Pad/Watery Lead listening, sustained playing/retriggers/resonance at all rates, physical MIDI, Firefox/Safari, interrupted audio and broader browser matrix. No manual listening or hardware claim is made. Release-end tracking reset/listening observations from PR #30 remain recorded, not silently dismissed or changed.
- **Later phases:** settings, UI, accessibility, CSP/configuration type checking and other existing release tasks stay in their original destinations.

No actionable regression gap remains from this audit's requested list. The unresolved historical measurement risk is explicitly bounded/deferred; no reproduced production defect requires a behavior change or architectural approval. Phase 5 can close after independent review while these release and later-phase tasks remain open.

## Reproduction

Run the repository gate without updating baselines:

```sh
npm run lint
npm run lint:css:check
npm run typecheck
npm run typecheck:tests
npm run test:run
npm run check:filters
npm run test:filters
npm run build
node scripts/check-filter-distribution.mjs
npm run check:audio-assets
node scripts/phase5-closing-mutations.mjs /tmp/closing-mutations.json
```

With an isolated native Chromium CDP endpoint in `VOICE_BROWSER_URL`, Vite at 5173 for source imports and the freshly built app preview at 5192, use the existing drivers (each selects all three rates):

```sh
VOICE_APP_URL=http://localhost:5173 node scripts/voice-browser.check.mjs /tmp/closing-voices.json
VOICE_APP_URL=http://localhost:5173 node docs/reviews/lo-range-owner-probe.mjs /tmp/closing-lo.json
VOICE_APP_URL=http://localhost:5192 node scripts/midi-readiness.check.mjs /tmp/closing-midi.json
VOICE_APP_URL=http://localhost:5192 node scripts/midi-readiness.check.mjs /tmp/closing-panic.json --panic
VOICE_APP_URL=http://localhost:5192 node scripts/filter-composition-browser.check.mjs /tmp/closing-filter.json
```

Repeat the complete voice driver three times with source edits stopped; retain each result rather than retry a failing case. For historical native rejection, archive `bf35457` to an isolated directory, link installed dependencies, build/preview it on a separate port, and run the **current** MIDI driver against that preview with `--powered-off --rate=48000`. Require the gate-event assertion failure above, not a navigation/readiness timeout.


### Subsequent independent review after PR #35

The maintainer reports confirmed shared-timestamp scheduling error: approximately **1% of rapid production glide notes started 128 frames apart**, transient pitch differences reached **about four cents**, and final pitch was exact. This supersedes the earlier unresolved-measurement-only classification of OSC3 handback risk; a shared note-event timestamp is the proposed separate correction. Do not attribute every historical trace to this cause without retained captures. No oscillator scheduling change is included in the filter sample-rate proposal.

The independent review also observed a **96 kHz native filter-composition attack-phase ratio of 1.008 in one of seven runs**, failing the required 2% difference. Preserve the threshold and investigate capture/response behavior; no automatic relaxation or claim of a proven contour defect. Chromium offline upgrades succeeded from both then-current main and the legacy pre-PR #7 service worker. These are maintainer-supplied independent-review results, not new runs in this documentation task; exact browser version/rate trace artifacts were not supplied here. Manual listening, physical MIDI and Firefox/Safari remain open. See [Phase 6 proposal](filter-sample-rate-proposal.md).
