# Phase 7 A — persisted settings validation

Status: **Phase 7 COMPLETE** following independent approval and merged PR #40 (`dc814c0`). PRs #38/#39/#40 complete A/B/C; final merged baseline: **1,307 application tests / 76 files, 179 DSP/runtime checks and ten offline checks**. Historical implementation/review evidence below is retained. Manual release qualification remains outstanding.

Baseline `d940cf9` (merged PR #37), following explicit approval of the settings proposal with the oscillator-frequency amendment and A/B/C sequencing. This PR includes the already completed Phase 6 closure/delay regression follow-ups. This paragraph records the original PR A scope; subsequent B/C work is now merged.

## Contract, domain and compatibility

`settingsPrimitives.ts` defines finite numeric domains shared with branded constructors; `settingsContract.ts` maps every canonical persistent leaf to a validator. Defaults come from the unchanged DEFAULT_SYNTH_STATE, not a duplicate default patch. A field-by-field reconstruction follows that shape, preserves valid siblings/zero/false/fractions/enums, rejects wrong JSON types and removes unknown/runtime/prototype keys. The only type assertion is at the constructed/validated boundary. All nested records are freshly built, so repairs do not mutate defaults or input records.

Oscillator tuning is **-12…+12** in serialized persisted settings. Both `calculateTuningRatio` and `osc3FixedFrequency` already clamp oscillator tuning to that interval; the latter explicitly documents saved ±12 values outside visible ±8. Tracked tuning bounds master/oscillator to ±12 each and fine cents to ±1200 before exponentiation; fixed OSC3 uses `440*2**(oscTune*3/8 + masterTune/12)`, then existing frequency/sample-rate/footage guards. These pitch functions are unchanged. Existing compatibility fixtures and the new matrix retain -12/-9/-8/0/8/9/12 exactly. No legitimate supported wider serialized value was found. Values such as persisted 13 previously saturated downstream at +12 despite displaying an unsupported value; they now use the canonical default instead of being silently clamped. No unrestricted finite-number domain or migration flag is introduced. URL decoding remains deferred and unchanged.

Canonical state, configured no-saved-state startup preset and URL defaults remain separate. Missing storage still selects the configured startup preset. Present malformed/partial/null data repairs against canonical defaults. Missing effectsEnabled remains true as before. External input is always off at startup, while its valid volume (including zero) survives. Preferences are loaded separately; their validation belongs in PR C.

The frozen fixture contains canonical state, configured startup preset, all **35 production factory states and their current complete URL output**. A separate development-mode fixture covers the starter preset. Defaults, factory data, converters and URL implementation were unchanged while capturing these fixtures. Tests compare exact fixtures without regeneration in normal runs. Brands now reject non-finite/wrong-type values using shared limits; valid values and existing error messages/ranges remain. This does not complete URL safety: malformed URLs may still throw until PR B implements the approved adapter.

## Persistence and recovery

`loadSynthSettings` reads bare JSON as unknown and validates before `createInitialState` receives it. Missing/invalid nested objects cannot remove mixer or oscillator fields. Unknown AudioContext, active-key, options and action-looking fields cannot overwrite runtime initialization. The existing Zustand owner/actions remain intact; no new schema dependency or store refactor.

Repaired canonical JSON is written only after the complete validation succeeds and only if repair was needed. Valid records, including alternate property ordering, are not rewritten. After successful repair, repeated reads/reloads do not write again. Malformed JSON gets a complete safe patch. Read/getter denial behaves as unavailable storage and preserves existing no-saved-state startup policy. Repair-write denial leaves the safe in-memory state usable; another startup may retry a failed write, but there is no polling or retry loop.

The typed-storage factories are now constructed lazily inside guarded access functions. Their previous eager construction could access a denied localStorage getter during module evaluation, outside recovery. Preference/panel serializers and validation semantics remain unchanged. A native denial run also demonstrated that the preset dropdown's raw identity read could still crash startup. The sole change there is a guarded read returning no identity on denial; sorting, modified status, identity writes/clear bookkeeping and PR C policy are deferred.

`resetSynthSettings` removes only `minimoog:synth-settings` and `lastLoadedPresetId`. It never clears all localStorage. The error boundary offers this targeted reset/reload action and reports removal denial. Native recovery checks prove preferences/panels survive, a clean root URL starts after reset, and denied removal displays feedback. The fixture uses the known legacy grouped URL failure only to expose the error boundary; reset does **not** erase/change URL parameters or claim to repair malformed URLs. PR B remains necessary.

## Regression and historical rejection

48 new application tests cover complete/missing/malformed/root/nested data, every canonical leaf's wrong types, finite brands, strict numeric primitives, legacy tuning, consent, runtime stripping, valid zero/false/fractions, storage getter/read/write/remove denial, repaired reloads, one-time writes, targeted reset and exact golden fixtures. Existing initialization tests and all earlier voice/DSP tests remain.

Seven isolated mutations fail assertion checks: historical unchecked storage admission, old NaN-permitting comparison-only numeric validation, shallow reconstruction, dropping falsy leaves, rewriting every read, runtime-key admission and broad storage reset. No import/syntax/reference/type fixture failures count. The historical null-volume case fails the repaired-volume assertion rather than requiring a startup crash. The Phase 6 delay clearing/head-reset/wet-mix mutation evidence is retained separately.

## Native and gate evidence

Chrome for Testing 143.0.7499.4, isolated profile, production preview, muted graph sinks; system volume unchanged. Fresh build requests bypass stale service-worker/HTTP caches for startup verification.

**18 production startup cases**: absent, valid, damaged, partial, malformed JSON and denied storage at actual **44.1/48/96 kHz**. Every case renders the power control and initializes the acknowledged filter/persistent three-voice graph with finite gain/frequency/detune values. Valid legacy OSC3 values -12/+12/+9 are retained. Damaged volume/time repair to canonical 9.5/2.5 while mainVolume zero survives; runtime fields disappear. Valid records generate zero writes, repaired records one. Twelve subsequent reload cases remain usable with zero additional repairs/writes. These are startup/AudioParam-state checks, not listening or new DSP fidelity claims.

The native reset fixture verifies targeted deletion, clean startup and explicit denied-reset feedback. Unit tests additionally cover a throwing storage getter and repair-write denial. Native denied-storage access originally reproduced the unguarded preset identity read; the minimal guard resolves that dependency. Earlier source-investigation delay_time=50 and null-volume evidence remains historical and clearly distinguished from the candidate's persisted-state results.

The final gate/build and native runs use an isolated export of the PR content, excluding concurrent unrelated workspace branding edits. Complete gate: **1,105 application tests / 68 files**, **179 DSP/runtime checks**, **ten audio/offline checks**, lint/CSS/app/test types, production build, distribution/licensing and unchanged reproducible Emscripten WASM. No DSP, delay or static baseline changes. [Retained implementation evidence](settings-validation-a-evidence.json).

Reproduce with repository gate commands; mutations: `node scripts/settings-validation-mutations.mjs <output.json>`. Native: an isolated autoplay-enabled CDP Chromium in `VOICE_BROWSER_URL`, fresh production preview in `VOICE_APP_URL`, then `node scripts/settings-startup.check.mjs <output.json>` and `node scripts/settings-recovery.check.mjs <output.json>`. The startup script uses the frozen fixture as test input, not a production hook. Do not regenerate fixtures to conceal changed valid behavior.

## Remaining work

PR B: shared URL adapter, version 1, durable links, safe output serialization, and frozen legacy group/missing/default semantics before any changes. PR C: preset application/export, preference/panel validation and identity bookkeeping. No executable preset importer. Existing malformed-URL behavior is not declared fixed in PR A.

Shared timestamp scheduling, filter native measurement intermittence/reference-derived stress bounds, harness work, sonic/hardware calibration and all existing manual release tasks remain open. Firefox/Safari, physical MIDI, preset/custom LO listening and subjective sound quality are not claimed verified here. Phase 7 as a whole is not complete.

## PR #38 pre-merge malformed mixer URL correction

The independent review at `02fde88` identified a **new startup regression introduced by PR A's stricter branded constructors**, not a pre-existing startup exception. `mix_noise_vol` and `mix_ext_vol` still used bare parseFloat: `abc` became NaN, which previously passed comparison-only brands and could corrupt controls/persistence. PR A correctly rejected NaN but exposed these two unchecked URL callers as startup throws.

Both reproduced in the pre-correction production build: `?mix_noise_enabled=true&mix_noise_type=white&mix_ext_vol=0&mix_noise_vol=abc`, and the corresponding link with noise volume 0 / external volume abc. The narrow correction uses existing `parseOrDefault(value, 0)` for exactly those two fields. No URL versioning, group/default redesign, stricter string grammar, clamp or PR B implementation. Valid zero/fractions, missing defaults, the existing group gate and permissive numeric-prefix parsing remain unchanged; microphone enablement remains off.

Seven focused tests were added. Before correction, the two new malformed-value assertions failed with NaN constructor exceptions (110 passes / two failures in the URL file). After correction, all 112 URL tests pass. The native production driver `scripts/pr38-mixer-url.check.mjs` reproduces the old error boundary using `--expect-error`, and verifies usable startup plus persisted zero fallbacks after correction. [Retained follow-up evidence](pr38-mixer-url-follow-up.json). Complete gate after this correction: **1,112 application tests / 68 files**, **179 DSP/runtime checks**, **ten offline checks**, lint/CSS/app/test types, production build, source/license/distribution and reproducible WASM. Broader malformed URL behavior remains PR B work; this follow-up does not reclassify all URL failures as pre-existing or resolved.


## Status after merged PR #38

PR A merged as `3d6b147`, including its narrow pre-merge mixer-URL correction. The historical PR B limitations above are superseded by the separate [PR B implementation](settings-validation-b-implementation.md), pending independent review. Its tests also isolate consent-only and unknown-field-only persistence repairs. PR C and all deferred release verification remain open.


Phase 7C disposition after merged PR #39: the previously deferred preset/preference/panel/identity boundaries are now implemented pending independent review. [C behavior and validation](settings-validation-c-implementation.md). Earlier A/B limitations remain historical evidence, not claims that the C boundaries are still unimplemented.
