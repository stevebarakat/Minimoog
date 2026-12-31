# PR #28/#29 test-only review follow-up

Historical distribution note: references below to both/two shipped processor interfaces describe the PR #29/#30 checkpoint. PR #35 removed the non-optimized implementation; current main ships only `huovilainen-worklet-processor-optimized.js`. [Sample-rate and rename proposal](filter-sample-rate-proposal.md) awaits approval.

**Superseded distribution status:** The preceding note describes the pre-PR #36
checkpoint. PR #36 implemented the approved sample-rate correction and renamed the
retained file to `huovilainen-worklet-processor.js`; its registered identifier
remains `huovilainen-worklet-processor-optimized`. Only that processor is shipped.
See [merged implementation evidence](filter-sample-rate-implementation.md).
Historical interfaces and measurements below remain unchanged.


Implementation: [PR #30](https://github.com/stevebarakat/Minimoog/pull/30), open for independent review; not merged.

Baseline: latest main `72d836c`, merged PR #29, **980 ordinary tests / 66 files**, **78 DSP/runtime checks**. The original timer-only PR #29 section in the audit is explicitly superseded by the merged cutoff-owner implementation. This follow-up changes tests, native harnesses and documentation only. Executable production TypeScript, processor/C code, WASM, coefficients, audio fixtures and architecture remain unchanged. The licensing addendum updates the C header comment, its source checksum and matching notices/build documentation.

## Focused corrections

- Native MIDI pitch now uses `440 * 2^((midi-69)/12)` at 8′, without the obsolete `/2`. The full-app voice harness uses `440 * 2^(fine/1200)` instead of 220, retaining the real +2/−1/0-cent factory offsets. Musical/numerical pitch bounds are unchanged.
- The voice harness discovers the store import from `useOscillatorFactory.ts`. `Minimoog.tsx` no longer imports `synthStore`, so its old source-regex lookup failed before reaching pitch assertions. The harness still runs the actual full app via Vite; the MIDI harness also supports the production preview. Its steady-pitch window now explicitly excludes coefficient settling, as documented below.
- Existing pointer/QWERTY/MIDI × glide × tracking × modulation cases now assert the unweighted `noteOctaves` used by WASM on first attack, overlap, handback, cross-source priority and retrigger. The queued-readiness cases also assert the last selected note's octave payload.
- Six focused contour-zero ownership cases assert `noteTracking.octaves` across C5/A4 overlap and handback, with a deliberately different rendered note. No contour attack is invented; the final owner still releases normally.
- Two control-resend cases cover each changed cutoff, contour amount and tracking switch in both modulation modes, requiring the complete current control packet. A rendered-note change cannot create tracking/gate traffic or retrigger the contour.
- Source replacement at 20 ms must not sample immediately, add a write, or move the next tick off 32 ms. That tick must sample the newly committed callback once; cleanup must stop it. This extends the existing parameter-edit cadence regression rather than redesigning sampling.

## Documentation corrections

PR #28 changes only 8′ oscillator multipliers, not every oscillator in a patch. All-8′ oscillator fundamentals transpose an octave (the filter/noise/effects path is not transposed as a whole), while mixed-range patches change their internal intervals: 8′/16′ changes from unison to an octave and 8′/4′ from two octaves to one. Serialized presets and URLs were not migrated. OSC3's synthetic 8′ modulation-source rate also doubled; the existing 16 ms cadence remained.

The 21 PR #28 regression cases are one mapping check, five direct base-oscillator cases with an actual in-flight two-second glide, and fifteen shared-hook cases across oscillatorKey/range settings. The hook fixtures use the standard base creator with zero fine detune, not three distinct app/registry factories. Their approximately 20.94 ms default glide finishes before the later range edit. The test title and audit now describe final-glide coverage accurately; no new factory behavior is claimed or tested here.

Release planning marks PR #29 merged, with 980/66 and 78 as its historical validation baseline. Release, attack/decay continuity and cutoff ownership are complete; coefficient sample-rate retuning and delay work remain open. At that checkpoint, source references identified `rangeToMultiplier`, the C control functions and the two then-shipped interfaces rather than stale line numbers or the removed JS tracking writer. Current main retains only the optimized interface. The old 220 Hz table in persistent-oscillator documentation is labeled historical, not a current target.

## Validation and historical rejection

Full gate: **989 ordinary tests / 66 files**, no expected failures; ESLint, CSS, app/test TypeScript, byte-for-byte Emscripten 4.0.14 filter rebuild, **78 unchanged DSP/runtime checks**, production build, exact source/notices/distribution and six versioned-audio/offline checks pass. The static filter baseline and shipped DSP artifacts are unchanged.

`node scripts/review-followup-mutations.mjs /tmp/review-mutations.json` archives `72d836c` into a temporary directory and copies only the updated tests into it. Every production mutation is confined to that scratch archive. Intended assertion failures:

| Historical-behavior mutation | Failed / passing targeted cases |
| --- | --- |
| Omit noteOctaves | 38 / 143 |
| Use the stale rendered note | 44 / 137 |
| Replace owned noteTracking with zero | 6 / 175 |
| Restart sampler when source callback changes | 1 / 180 |
| Omit each control's resend dependency | 2 / 179 for each of four controls |

All eight mutations fail at assertions, without TypeError/ReferenceError/SyntaxError fixture failures. The two new payload paths cannot pass merely because an obsolete startCutoff field remains correct.

Native voice harness: sequential actual **44.1/48/96 kHz**, **90 pitch cases**, each checking oscillator-probe and final-output pitch, plus **48 owned-note filter events**, idle/release silence, rapid notes and power/resource reuse. No page errors; one context, three voice sources and three control sources remain. The corrected target is tested with the actual app offsets and existing tuning/bend/modulation controls.

Native MIDI: **21 production-app scenarios / 108 checks**, including **75 pitch cases**, pass at actual **44.1/48/96 kHz**. The largest absolute pitch error is **0.000393 cents**, less than 0.2% of its original span-derived bound. No error bound was widened.

Initial runs at 44.1/48 kHz exposed post-filter transients after the power-cycle C4 handback. A diagnostic read 261.895245 Hz at the output while the native oscillator parameter was the correct 261.9279785 Hz (target 261.9279817 Hz, detune zero). The existing 0.1-per-128-sample-block coefficient smoothing had not settled before the analyser's window began. The harness now excludes `ceil(log(1e-5)/log(0.9)) = 110` filter blocks before the existing analyser-fill wait, reducing the remaining coefficient step below 1e-5. This is a derived steady-pitch measurement window, not a production delay, coefficient change or relaxed pitch assertion. The earlier incomplete runs are not counted as passes. Envelope-transition sound, coefficient sample-rate fidelity and listening quality remain separate from these steady-pitch checks.

The historical native expectation mutations change only the two corrected expressions back to their half-frequency forms, retaining the repaired source lookup. On the unchanged current app, the voice harness fails its first OSC1 pitch assertion (440.508655 Hz versus 220.254301 Hz); the MIDI harness fails all seven 44.1 kHz scenarios at pitch assertions with measured frequencies approximately twice the stale targets. There are no native fixture TypeError/ReferenceError failures. These checks reject the stale test expectations, not a modified production synth.

Reproduce successful native runs with isolated autoplay-enabled CDP Chromium and the indicated servers:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9244 VOICE_APP_URL=http://127.0.0.1:5192/ node scripts/midi-readiness.check.mjs /tmp/followup-midi.json
VOICE_BROWSER_URL=http://127.0.0.1:9244 VOICE_APP_URL=http://127.0.0.1:5191/ node scripts/voice-app.check.mjs /tmp/followup-voice-44100.json --rate=44100
# Repeat voice-app sequentially with --rate=48000 and --rate=96000.
```

Use a production preview on 5192 for MIDI and Vite on 5191 for voice-app's source-module access. Hardware output stays muted through the harness's zero-gain sink; system volume/mute are untouched. MIDI ports/disconnects are simulated. These are automated pitch/control checks, not listening or physical MIDI verification.

## Remaining observations

**Listening remains open.** Test attack/decay continuity, current-value retriggers, short notes, note handbacks, modulation toggles and filter-release endings by ear, including Firefox/Safari and physical MIDI. The automated waveform/phase assertions and muted native runs do not establish click-free or musically preferred behavior. Fixed-44100 ladder coefficient fidelity at other sample rates remains separate from PR #29's corrected envelope elapsed time.

**Release tracking has an intentional endpoint change.** While releasing, the C owner retains the last sounded note's tracking even after React activeKeys becomes null. When the contour reaches idle it resets keyOctaves to zero, so the base cutoff—and its base-relative modulation contribution—can change at that boundary. The coefficient smoothing remains, but a target change may be audible if the loudness/effects tail is still exposed. The modern C controls determine this tracking; the legacy envelopeRelease.targetCutoff field alone does not prove it. Existing DSP assertions cover retained tracking during release and reset at idle; this PR strengthens the gate-input payload assertions without changing that policy.

A zero-valued contour can still spend the configured release duration in phase 4 before idle and no-note tracking. Listen for the resulting release-end change with keyboard tracking enabled and differing loudness/filter decay times. This is an observation for separate product/listening review, not a new DSP fix, architecture approval or claim of a newly repaired defect in this test-only PR.


## Licensing documentation addendum

The C header now records PR #29's 2026-12-27 control/envelope modifications:
single-owner composition, normalized contour, real release, continuous phase
progression, current-value retriggers and released-note tracking, with actual
envelope sample time supplied by the worklets. All existing upstream copyright,
attribution, SPDX and LGPL-2.1-or-later text is retained. Root and deployed
third-party notices and the readable notice page carry the same dated history.
The shipped build README now documents the actual math imports and separates
actual-rate envelope timing from unchanged fixed-44100 coefficient formulas.

Only the C comment and its corresponding SHA256SUMS source entry change. The C
body from the first include onward, WASM bytes, build script and all existing
license texts match the preceding PR revision byte-for-byte; no executable C,
DSP behavior or license assignment changes are included.

The existing distribution validator now checks required deployed licenses,
corresponding C/WASM, the then-shipped worklet interfaces, build script/instructions, dated
modification notices, current documented WASM math imports, deployed checksums
and readable-notice links, as well as exact source/distribution tree equality.
It runs in the existing CI distribution-validation step. Scratch-only negative
checks reject a missing dated C notice, missing LGPL text, stale build README
and unmatched deployed source.

Verification passes: Emscripten 4.0.14 byte-for-byte rebuild, all **78** existing
DSP/runtime checks, app type check/production build, updated distribution
validation, six audio/offline checks and ESLint. The 989-test full-gate and native
pitch results above remain the preceding follow-up's validation record; no
native audio or executable behavior was changed by this addendum.
