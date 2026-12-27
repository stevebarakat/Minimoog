# Huovilainen sample-rate and processor-name proposal

Status: **approved by the maintainer and implemented; awaiting independent PR review**. [Measured implementation evidence](filter-sample-rate-implementation.md). The proposal checkpoint below is historical. Baseline: merged PR #35, `main` at `6f8b71d`, 1,057 application tests / 67 files, 82 DSP/runtime checks and seven audio/offline checks. Phase 5 is complete; this begins the bounded Phase 6 investigation. At the proposal checkpoint, no DSP or processor rename was implemented. Shipped README/documentation corrections are included.

## Existing defect and ownership

`public/audio/moog-filters/huovilainen/huovilainenFilterKernel.c` uses `SAMPLE_RATE = 44100` in `updateFilterCoefficients()`, irrespective of the rendering context. `filterSingleton.ts` registers the versioned optimized module URL from `audioAssets.ts`, fetches the versioned WASM with integrity, creates its registered node, and waits for `filter-ready`. The processor instantiates imported memory, calls `exports.init()`, binds controls and acknowledges readiness. **No sample-rate export exists and no rate reaches the coefficient calculation.**

AudioWorklet global `sampleRate` already belongs to the actual context; the retained processor uses `frameCount / sampleRate` for `updateEnvelope()` at process and message boundaries. The actual-rate envelope fix in [PR #29](pr29-filter-cutoff-proposal.md#approved-implementation-and-verification) remains correct. `filter()` still processes one 128-frame block with two ladder iterations per input sample. Node fixtures initialize the same WASM directly and currently assume 44.1 kHz unless their input generator uses another rate. A test that changes only envelope timestamps cannot certify coefficient fidelity.

WASM remains the sole cutoff owner: `targetCutoff = guard(B + D*E + M)`. Raw controls, authoritative gate tracking, normalized contour, release-to-idle and independent modulation retain their established meaning. Coefficients use the smoothed cutoff; neither React nor the worklet should introduce another final cutoff writer.

### Complete rate-dependent inventory

| Calculation | Current behavior | Proposed policy |
| --- | --- | --- |
| `fc = cutoff / 44100`, then upper clamp `0.48` | Same digital tuning at every rate; physical response shifts | Divide by validated actual rate, preserve normalized clamp |
| `f = fc * 0.5` | Two-iteration oversampling convention | Retain factor and two iterations; do not divide by the rate twice |
| `fc2`, `fc3`, `fcr = 1.2*fc3 + 0.3*fc2 - 0.4*fc + 0.9988` | Frequency correction polynomial | Same constants/order, actual-rate `fc` |
| `acr = -2.5*fc2 + 1.2*fc + 0.9968` | Resonance amplitude correction | Same constants, actual-rate `fc` |
| `tune = (1-exp(-2*PI*f*fcr))/thermal` | Integrator coefficient | Same formula, precision/order and thermal constant |
| `resQuad = 2*resonance*acr` | Feedback coefficient | Same resonance mapping/multiplier, corrected `acr`; do not recalibrate resonance |
| Per-sample DC feedback `0.995f` | DC-block pole in Hz scales with rate | Preserve its 44.1k pole time constant with `pow(p0, 44100/Fs)` |
| Cutoff/resonance smoothing `0.1f`, once per 128-frame `filter()` | Smoothing takes less time in seconds at higher rate | Preserve its reference time constant with `1-pow(1-alpha0, 44100/Fs)` |
| Half-step feedback average and stage/delay state | Discrete algorithm phase compensation | Preserve `(stage[3]+delay[4])*0.5`, iteration/state topology; do not redesign delay compensation |
| Envelope time | Already actual-rate seconds | No change |
| Worklet metrics modulo `44100*2` | Reporting cadence, not an audio coefficient | Document separately; leave unchanged in this bounded DSP task |

Thermal scaling, enhanced-tanh asymmetry/harmonic/intermodulation constants, cutoff/contour/tracking laws, modulation bounds and knob/time mappings are rate-independent controls/calibration. Do not change them. No delay-buffer work is implied by the ladder's internal delay state.

## Baseline evidence and expected behavior

A read-only [characterization script](filter-rate-characterization.mjs) renders **existing** shipped WASM in Node. It feeds a 0.001-amplitude sine, cutoff 1,000 Hz, resonance zero, renders two seconds and projects the final approximately one second onto the input frequency. This is an illustrative steady response estimate, not a native measurement, corrected implementation or exact -3 dB cutoff calibration.

| Actual-rate input generator | 400 Hz gain | 1,000 Hz gain | 4,000 Hz gain |
| --- | --- | --- | --- |
| 44,100 Hz | -2.691 dB | -12.391 dB | -49.870 dB |
| 48,000 Hz | -2.306 dB | -10.951 dB | -47.110 dB |
| 96,000 Hz | -0.736 dB | -3.458 dB | -26.186 dB |

Reproduce: `node docs/reviews/filter-rate-characterization.mjs`. Steady sample sequences at equal normalized frequencies are governed by the same old discrete coefficients; physical ladder response scales approximately by `Fs/44100` (1, 1.088435, 2.176871). This is not a claim that the ladder's knob frequency equals a conventional -3 dB corner or that the nonlinear full filter scales perfectly for every signal.

The DC pole's equivalent frequency is about 35.182/38.293/76.586 Hz at 44.1/48/96 kHz. The block smoother's exponential time constant is about 27.548/25.310/12.655 ms. These differences survive a denominator-only ladder fix.

Proposed expected behavior:

- **44.1 kHz:** preserve current static response and parameter trajectories within existing baseline tolerance. Use exact existing float literals on the reference-rate path (including `0.995f` and `0.1f`) and preserve ladder expression order. Do not regenerate the 28 static baselines to obtain a pass.
- **48/96 kHz:** nominal cutoff and resonance controls operate on the actual physical-Hz axis. Preserve low/mid-band response approximately across rates, plus DC and smoothing time constants in seconds. Near-Nyquist and nonlinear responses need characterization, not a promise of sample-identical outputs or identical self-oscillation thresholds.
- Clamp `fc` at **0.48** as today: the corresponding physical clamp becomes 21,168 / 23,040 / 46,080 Hz. Keep the existing control-domain bounds separately; do not globally limit composed cutoff to 20 kHz or retune its mapping.

This corrects sample-rate dependence of the existing digital model. It does not claim hardware-exact response, a new oversampling design, warmth improvement or a more authentic ladder calibration. Higher-rate patches intentionally change sound relative to the erroneous implementation, without preset edits, migration or legacy flags.

## Proposed implementation and numerical guards

Add a C export `setSampleRate` with a success/failure result, a 44,100 Hz default for standalone/legacy WASM callers, and initialized per-instance rate state. The worklet must require the new export, call it **after `init()` and before binding/acknowledging readiness or processing any block**, using the AudioWorklet global. A missing/invalid interface must take the existing filter-error/readiness-failure path, not silently acknowledge a 44.1k fallback. Keep context-scoped cancellation, generation checks and graph routing.

Reject non-finite, non-positive or unrepresentable rates and any non-finite derived coefficient set atomically, retaining the previous valid rate/state. Do not reset contour, stage, DC history, frame count or controls in the setter. The app configures once per module instance; context replacement creates/configures another instance rather than mutating the active context rate. Init must have a documented deterministic default; test init/setter ordering and repeated initialization explicitly.

Preserve finite control guards and existing normalized stability clamp. For supported rates the DC pole must remain strictly between zero and one, smoothing in (0,1], and ladder coefficients finite. Validate derived values before publication; do not conceal unstable output with a new limiter, arbitrary cutoff floor or state reset. Use the existing float/double arrangement and reference literals; derive time-constant factors in sufficient precision once per rate. Changing to `expm1`, new polynomial coefficients, thermal retuning or per-sample parameter smoothing would introduce extra reference differences and is not proposed.

The setter and interface binding are the only new control path. No audio resources, timers, envelope engine or state-ownership abstraction. Preserve resonance's existing UI mapping and supported legacy resonance test values, including 2; this proposal is not authority to broaden/restrict the public resonance range. Stress testing must establish where the retained algorithm is stable rather than presume finite coefficients prove bounded nonlinear output.

### Numerical and frequency-response acceptance plan

Keep every existing tolerance. For new tests, use the following **provisional acceptance criteria**, finalized from reference measurements before evaluating the candidate, never relaxed merely to pass:

1. Exact reference-rate coefficient/default equivalence and existing static baseline tolerance (`2e-6 * max(1, |reference|)`); time-constant rate equations checked independently, not by copying candidate code. Invalid-rate calls preserve output/state; missing setter fails readiness. Test actual WASM imports/exports and processor invocation order.
2. Stepped sine/impulse response at common physical frequencies, settled controls, low input amplitude and resonance zero/0.5/1/2, cutoffs 50/100/1k/5k and high cutoff/clamp extremes. Compare settled fundamental gain/phase, resonance peak frequency/height and stopband rolloff with an independent numerical reference using the retained equations and actual rate. Use fitted amplitude/phase with sufficient cycles, reject silence/noise-floor comparisons, and quantify window/numeric uncertainty before setting per-metric error bounds.
3. Cross-rate low-level magnitude target: within **0.5 dB** of the 44.1k physical-frequency reference for a predeclared low/mid-band grid up to `min(5 kHz, 0.1*44100)` where reference magnitude exceeds -40 dB. This is a proposed criterion, not a measured candidate result or a universal resonant/near-Nyquist bound. Report high-resonance peak and upper-band deviations separately; if a target requires retuning the algorithm, stop for approval rather than alter constants.
4. DC decay and parameter step trajectories measured in seconds; suggested new time-constant error bound **1% plus one 128-frame block** for block trajectories (one sample for DC). At 44.1k keep existing trajectory baselines. Extend renders for low cutoff and self-oscillation; require all output/state diagnostics finite, no runaway growth, and bounded steady behavior under silence, impulses, DC, rapid cutoff/resonance extremes and repeated controls. Establish a reference-derived amplitude envelope per regime; do not require silence where resonance sustains oscillation.
5. Retain zero-wheel exact deterministic equivalence, simultaneous contour/modulation through all phases, current-value release/retrigger continuity, owned-note tracking through release and eventual idle at all rates. Separate envelope timing assertions from coefficient/listening claims.

Historical/mutation rejection: force rate to 44100, omit worklet setter, call setter before an init that overwrites it, double-divide oversampling, omit DC correction and omit smoothing correction. Each must fail its specific response/initialization/time-constant assertion; no timeout or fixture exception counts. Keep historical 44.1k WASM as read-only comparison evidence, not as a shipped alternate.

## Processor rename and historical-URL collision

Rename **the retained optimized implementation**, not a restored basic file, to `huovilainen-worklet-processor.js`. Destination bytes previously registered the deleted basic implementation in releases before PR #35. Fresh path equality is not sufficient evidence of correct loading.

Recommended minimal policy: rename the file but **retain registered name `huovilainen-worklet-processor-optimized`** as an implementation discriminator. `filterSingleton` continues requesting that name. The historical basic file registers only `huovilainen-worklet-processor` and cannot satisfy it, so stale bytes fail rather than silently process audio. Renaming the registered identifier as well is an additional compatibility decision requiring approval; do not automatically adopt the historical basic identifier or publish two implementations/aliases.

Update `AUDIO_ASSET_PATHS.filterProcessor`, test fixture filenames, distribution inventory, notice-page link, shipped README, integration/implementation guides and current documentation references. Keep historical records labeled as such. No raw `addModule` path in app runtime: use the generated **new content-versioned URL**. Ensure that its digest differs from every known historical basic asset; verify bytes/registered name and the required WASM setter/readiness contract. `addModule` itself does not use the WASM fetch helper's integrity option: protection here is versioned identity plus release-install integrity and interface checks, not an invented runtime SRI guarantee.

`vite-audio-assets-plugin.ts` rebuilds hashes and complete-release manifests from shipped bytes. No hard-coded cache purge or service-worker rewrite is proposed. Current worker matches versioned requests exactly in the current release cache; the old raw path or old `?v=` cannot satisfy the new query. Previous-release retention and explicit update acceptance remain. The pre-PR #7 worker's exact request lookup must likewise bypass an old unversioned basic asset when asked for the new versioned URL.

Verification must cover:

- Historical basic bytes seeded at the destination **raw URL and old versioned URL**, with both current complete-release worker and legacy pre-PR #7 worker; request new versioned module and prove actual bytes/registration, setter invocation, readiness and audio response.
- A still-open old app window through installation/activation, accepted update/reload across windows, failed/incomplete install rollback, network-off cold reopen and versioned module/WASM retrieval from the new release. Preserve supported old-window resource behavior and prior-release retention.
- Fresh install and upgrades from current main/PR #35 and a release containing the basic processor. Verify no stale basic processor executes, no unversioned app registration appears, no obsolete optimized **filename** remains required by the new manifest, and no pass-through filter can satisfy audio assertions.

Existing seven offline VM checks should be extended narrowly for this path reuse, with native Chromium upgrade runs. The independent PR #35 upgrades below are valuable baseline evidence but do not cover a future reused filename/new WASM interface.

## Build, licensing and review evidence

Retain upstream Victor Lazzarini/Csound, Dimitri Diakopoulos/MoogLadders attribution, LGPL-2.1-or-later C/WASM assignment, full LGPL text and MIT application/worklet/build assignment. Add a **new dated modification notice when implemented**, identifying actual-rate ladder normalization, and DC/smoothing policy if approved. Preserve the historical PR #29 notice; synchronize root/deployed third-party notices and notice page without rewriting upstream grants.

Rebuild C/WASM with pinned Emscripten **4.0.14**, `emcc -O3 -sSIDE_MODULE=1`, via existing build scripts. Update `SHA256SUMS` for matching C/WASM/build artifacts, then require byte-for-byte `--check`. Document the new export and initialization order in shipped README. Verify deployed corresponding source, licenses, interface, build instructions and all notice links. No compiled artifact or dated C modification is changed during this proposal.

Complete implementation gate: lint, CSS check, app/test types, full application suite, DSP/runtime tests, reproducible WASM, production build/distribution and offline asset checks. Native production-app coefficient response, contours/modulation and resource/lifetime checks must use **actual** 44.1/48/96 kHz contexts. Use source/factory tests for isolated diagnostics and production routing for end-to-end claims; preserve simulated-MIDI versus physical-device distinctions.

### PR #35 independent follow-ups (maintainer-supplied)

- Approximately **1% of rapid production glide notes started 128 frames apart**, with transient errors of **about four cents** and exact final pitch. This confirms a shared-timestamp scheduling defect; earlier “measurement uncertainty only” framing is superseded. Do not assign every historical failure to it without captures. Capture one authoritative event timestamp and pass through existing owners in a **separate** scheduling change, not here.
- **96 kHz filter-composition: one failure in seven runs**, attack-phase ratio **1.008** against required **2% difference**. Investigate measured phase/window response alongside the rate fix; keep thresholds and distinguish capture variance from a real contour defect. A coefficient correction is not automatic proof this intermittent assertion is fixed.
- Successful independent **Chromium offline upgrades from then-current main and legacy pre-PR #7 service worker**. These are supplied independent results, not new browser runs in this documentation branch; no exact browser-version/run artifacts were supplied here.

The shipped README now describes one processor; current checklist references are singular. Historical two-processor records are explicitly labeled, not rewritten as new validation. Missing competing-writer coverage in `useFilterParameters`, PR #25 maintenance, physical MIDI, Firefox/Safari, preset/custom LO listening and hardware checks remain open. Delay-buffer corrections, oscillator scheduling, synthetic-source unification, warmth and comprehensive dead-code cleanup remain excluded.

## Decisions requested

Approve (or amend) actual-rate ladder normalization with the unchanged normalized clamp, the proposed **DC pole and block-smoothing time-constant correction together**, reference-rate compatibility and the numerical validation policy. Alternatively defer DC/smoothing explicitly, accepting their remaining rate-dependent response rather than claiming complete physical-time invariance.

Approve the file rename with the retained registered identifier as stale-basic-byte protection, versioned migration tests and no alias. Approve intentional 48/96 kHz sonic differences without preset migration. No production implementation or rename proceeds before this approval. Listening fidelity, exact hardware calibration and broader release qualification remain separate decisions/tasks.

Documentation-branch validation: characterization of the unchanged WASM, ESLint, production build (including application types), corresponding-source/license/distribution validation and all seven offline asset checks passed. No corrected-DSP, new native response or renamed-URL migration run is claimed; these remain the implementation acceptance plan above. No C, WASM, processor executable, checksum or runtime source changed.
