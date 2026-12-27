# Actual-rate Huovilainen implementation and verification

Merged PR #36 (`6687c31`). [Subsequent independent review evidence](pr36-independent-follow-ups.md) qualifies the cross-rate measurements and documents remaining corrected-native intermittence. The seven passing runs below are historical evidence, not a reliability guarantee.

Baseline `6f8b71d` (merged PR #35), following explicit approval of the [proposal](filter-sample-rate-proposal.md). This focused change implements actual-rate ladder normalization, reference-time DC/block smoothing and the retained implementation's filename rename. It does not change ladder constants, resonance mapping, two-iteration oversampling, the normalized 0.48 clamp, cutoff ownership, envelope timing, oscillator scheduling, delay buffers, presets or warmth.

## Implementation and compatibility

C `setSampleRate(double)` derives the candidate float rate, DC pole, block smoothing and ladder coefficients before publishing them together. Non-positive, non-finite, underflowed/overflowed or numerically degenerate rates reject with 0 and leave previous state unchanged. Success returns 1. The reference-rate path uses exact `0.995f` / `0.1f` literals and the existing ladder expression order. Init restores the default rate/time constants; the worklet calls init, then requires successful actual-rate configuration, then binds/publishes readiness. It never acknowledges a missing/invalid interface. Read-only exports expose rate/coefficient values for verification; they are not competing writers.

The new `pow` math import is provided by the retained worklet and direct-WASM test helper and documented in shipped build instructions. The validated setter updates coefficients without resetting stage/DC history, controls or contour. Existing gate, release and modulation contracts remain under the sole WASM cutoff owner.

The filename is now **`huovilainen-worklet-processor.js`**, containing the retained optimized implementation. Registration stays **`huovilainen-worklet-processor-optimized`**. The former basic file cannot register that name. No alias or alternate implementation is shipped. Historical basic bytes are quarantined in a non-public `.txt` test fixture from `62656c9`, not restored as an executable asset. Runtime uses the generated new content-versioned URL; tests, distribution inventory, notice links and active guides use the new filename. A stale basic module cannot silently satisfy registration or the required WASM/readiness contract.

44.1 kHz behavior retains all existing static baseline tolerances and fixtures, unchanged. 48/96 kHz patches intentionally change response, DC cutoff and smoothing timing relative to the erroneous implementation; no migration or legacy flags. No hardware calibration or subjective fidelity claim.

## Numerical criteria and results

Before evaluating the candidate, an independent JavaScript recurrence of the retained ladder established the low-level cross-rate grid: cutoffs 50/100/1,000/5,000 Hz; inputs 20/50/100/200/400/1,000/2,000/4,000 Hz; include points whose 44.1k reference exceeds -40 dB. The independent model's maximum cross-rate difference was **0.344485 dB**, so the proposed **0.5 dB** criterion was retained. [Frozen reference results](filter-rate-reference-results.json). No constants or bounds were retuned to meet the candidate.

Candidate maximum cross-rate difference: **0.344471 dB**, at 96 kHz, 5 kHz cutoff, 4 kHz input. The zero-resonance model/candidate magnitude difference is at most **0.000063 dB**, below the declared 0.02 dB model-comparison bound. Phase comparisons use 0.02 radians. Additional 1k/5k cutoff, 500/1k/4k input comparisons at resonance 0.5/1/2 retain those same model bounds; the largest observed magnitude discrepancy is about **0.000133 dB**. Direct feedback coefficients match the independently computed unchanged resonance polynomial/multiplier. These sampled response points characterize passband, rolloff and resonant response; they are not a high-resolution or hardware-exact resonance-peak certification.

Time-constant checks derive physical seconds independently from the published pole/smoothing values, with a 1 microsecond numerical bound. A real `filter()` step checks smoothing application, not only a getter. Invalid-rate and repeated-valid-rate calls are compared against an untouched parallel module's rendered samples, proving atomic/state-preserving behavior. Contour progression/target survive a successful configuration call; init resets the rate defaults. All existing static-filter samples remain within their original tolerance.

Nonlinear stress covers cutoffs 20/50/1k/5k/21,168/100,000 Hz and resonance 0/0.5/1/2 at every rate, driven tone, DC and silence, plus **30-second** rapid cutoff/resonance edits and resonant release tails. Output and reported coefficients remain finite. The largest observed three-second peak is **2,553.49** at 44.1 kHz, 21,168 Hz cutoff, resonance 2; no limiter was introduced. The 200,000 test ceiling is a conservative gross-runaway guard, not a normalized audio/loudness specification or a close response-reference tolerance. Raw per-regime peaks and time histories are retained. Extreme legacy resonance can produce very large levels; finite/bounded testing is distinct from safe listening levels and musical quality. These finite test regimes do not prove global nonlinear stability for every arbitrary external control/input sequence.

## Native verification and the 96 kHz assertion

Chrome for Testing **143.0.7499.4**, macOS, muted sinks:

- Production module/WASM native OfflineAudioContext response at requested **and actual 44.1/48/96 kHz**: 1 kHz tone, 1 kHz cutoff, resonance zero yields **-12.390 / -12.378 / -12.310 dB**. Pre-correction 96 kHz was about -3.46 dB. Actual registered identity and readiness are required; pass-through would fail the gain assertion.
- Separate real production-app routing checks pass **24 MIDI readiness/power scenarios**: **126 rendered + 24 publication assertions** at all three rates, preserving graph ownership and input lifecycle.
- Production app contour/modulation checks pass four modes at every rate. A predeclared six additional 96 kHz trials plus the initial trial give **seven complete 96 kHz runs**, all passing existing thresholds. Attack modulation/plain ratios: **1.354–1.648**. Across candidate captures, minimum measurable modulation difference is **21.5%**, minimum contour difference **302%**. Zero-wheel equivalence and resource assertions remain unchanged.
- Three predeclared historical-main 96 kHz runs reproduce **one failure**, attack ratio **1.01523**, against the unchanged required 2% difference (the other attack ratios were 1.11034 / 1.15069). This aligns with the independent review's 1.008 failure. The old coefficient response makes the chosen physical-harmonic probe less sensitive at 96 kHz; the native cross-page energy statistic also varies with phase/window timing. Deterministic composition tests continue to prove both contributions. These results support the correction's effect but do not prove all historical intermittence had one cause or that the harness can never fail again. Any future violation must retain its evidence; no retry-to-pass policy or weakened threshold.

[Combined evidence](filter-sample-rate-evidence.json) distinguishes direct module, production app, historical comparison and independent model. Envelope timing and zero-wheel deterministic equivalence are separate from listening/coefficient fidelity claims.

## Real-browser historical-URL migration

Isolated old/new release servers and a separate Chromium profile test both **current complete-release worker** and **legacy pre-PR #7 worker**. Seed actual historical basic bytes at the reused raw URL and its historical content-versioned URL. Keep two fully loaded old app windows open, deliberately fail the new WASM download, and confirm failed installation does not replace the active worker. Restore the download, accept the waiting update, verify both old windows load the new bundle, then reopen the app offline.

Both paths pass. They request the new versioned module, register the retained identifier, receive readiness and render audible-signal-at-the-muted-sink output. Changing cutoff from high to low changes measured RMS from approximately **0.08 to 0.0004**, rejecting pass-through. The current-worker path retains the genuine previous release cache; the legacy path removes legacy caches. No historical basic bytes satisfy the new request. Automated VM checks additionally cover integrity, complete manifests, rollback, current/legacy path collision and offline assets. No cache purge or production service-worker behavior changes.

Excluded setup attempts: a fixture-server constructor error, missing desktop viewport, and switching deployments before the second window finished loading. The final harness waits for the old React power control before switching, avoiding an induced old-bundle download race. These failures are not counted as upgrade successes or production defects.

## Regression rejection, licensing and gate

`node scripts/filter-rate-mutations.mjs <output.json>` compiles isolated variants with the pinned compiler. Rejected: fixed 44.1k rate, double-divided oversampling, missing DC correction, missing smoothing correction, missing setter call, setter before init, and historical WASM without the interface. Failures are meaningful assertions, not syntax, reference or link errors. The historical basic registration test independently proves only the obsolete identifier is registered.

Dated C/root/deployed notice updates preserve upstream copyright/attribution, LGPL-2.1-or-later source/WASM terms, full license texts and existing MIT application/worklet/build assignment. Corresponding C, new WASM, build instructions, interface, notice links and checksums are shipped together. Pinned Emscripten **4.0.14** rebuild is byte-identical; no static audio baseline regenerated.

Complete gate passes: **1,057 application tests / 67 files**, **107 DSP/runtime checks**, **eight audio/offline checks**, lint, CSS, application/test types, production build, distribution/license/source validation and reproducible WASM. Phase 5 remains complete. Delay buffers, shared oscillator timestamp correction, missing parameter-hook competing-writer coverage, source unification, hardware-exact calibration, warmth, PR #25 maintenance and broader release/manual tasks remain separate. Physical MIDI, Firefox/Safari, preset/custom LO listening and subjective resonance/click quality are not claimed complete.

## Reproduction

Run the repository quality-gate commands in the approved proposal; `npm run test:filters` now includes `filter-sample-rate.check.mjs`. For numerical output: `RATE_EVIDENCE=/tmp/rate-numerical.json npm run test:filters`. For mutations: `node scripts/filter-rate-mutations.mjs /tmp/rate-mutations.json`.

With a freshly built preview and an isolated autoplay-enabled Chromium CDP endpoint in `VOICE_BROWSER_URL`, run `scripts/filter-rate-browser.check.mjs`, `scripts/filter-composition-browser.check.mjs`, and `scripts/midi-readiness.check.mjs` against `VOICE_APP_URL`. The composition driver accepts `--rate=96000` for the predeclared repeated investigation. Keep every run and every failure.

For migration: archive/build `6f8b71d` in an isolated directory with installed dependencies, then `python3 scripts/filter-upgrade-server.py /absolute/old-checkout` (stable test origins 5198/5199). Use a separate CDP browser and run `HISTORICAL_VERSION=<first-16-hex-of-historical-fixture-sha256> node scripts/filter-upgrade-browser.check.mjs /tmp/upgrades.json`. Restart the fixture server between complete trials. The historical comparison used an unmodified old build on port 5200.
