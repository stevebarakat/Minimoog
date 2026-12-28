# Phase 7 B — safe, versioned and durable shared links

Implemented from merged PR #38 (`3d6b147`), 2026-12-27. This is the approved URL boundary work. PR A's settings descriptors, primitive validators, canonical defaults and Zustand ownership remain authoritative. PR C and Phase 7 overall remain open.

## Transport and compatibility

`urlUtils.ts` maps transport names to the existing contract's leaves. It parses numeric text with the shared complete decimal/scientific grammar, then checks the same finite numeric domain as persisted settings. Signs, zero, fractions and supported scientific notation survive. Numeric prefixes, non-finite values, out-of-domain values, unknown enum tokens and non-boolean spellings use field-specific compatibility defaults; valid siblings survive. No clamping or throwing brands are used at this boundary.

| Format | Application policy |
| --- | --- |
| No `v`, or exactly one `v=0` | Historical group gates and missing-field defaults. Orphan fields remain ignored. Entered nested groups are complete replacements, as before. |
| Exactly one `v=1` | Each explicit field is independent. Missing fields retain the current safe patch; nested siblings are reconstructed before the existing shallow `loadPreset` boundary. Invalid present fields use the transport default. |
| Other, empty or duplicate `v` | Reject the whole link before applying settings. Preserve the query and existing saved patch; display the unsupported-version message and recovery action. |

Newly generated URLs contain `v=1`. The writer validates/reconstructs persistent leaves before formatting; it accepts unknown input and cannot dereference null/malformed nested settings. The UI copy handler sends its fresh store snapshot through this boundary instead of first dereferencing a second hand-maintained nested reconstruction. Unknown/runtime fields never enter an exported patch. Serialized persistence remains bare JSON.

URL compatibility defaults remain separate from canonical and no-saved-state startup defaults. Numeric fallbacks include oscillator frequency 0 / volume 5, mixer volumes 0, cutoff 3.9, contour 4.71, filter attack .3 / decay 0 / sustain 4.5, loudness attack .5 / decay 0 / sustain 5, LFO rate 5, glide .1, main volume 2.5, wheels 50, effects volume 7, delay time 4 / mix 0 / feedback 0 and reverb tone 5 / mix 0. Other numeric fallback values remain zero. In an entered v0 group, missing booleans remain false except effects-enabled's historical true default. Missing v1 fields do not acquire those group defaults.

**Intentional invalid-input changes:** the old decoder admitted unknown enums and an absent oscillator range as null; these now use canonical valid enum defaults (including 8′). Numeric text such as `2junk`, previously accepted as 2, now falls back. Supported oscillator tuning remains −12…+12, including OSC3 values outside its visible ±8 range. This does not change legitimate patches or normal control mappings. Empty/malformed enum tokens and out-of-domain tuning are not valid legacy values being migrated.

All **35 production factory states and raw unversioned URLs** remain frozen in PR A's unchanged fixture. Tests compare decoded fields directly with those frozen complete states and with v1 round trips. A new fixture captured against the merged, unchanged v0 decoder before editing freezes 19 group/default/orphan cases. The canonical, startup and development-starter fixtures remain unchanged. Normal tests never regenerate fixtures.

## Durability, recovery and consent

The URL hook has no clearing timer. Known links remain in the address bar beyond ten seconds and through reload. The recovery action **Open without this link** (also available when the instrument is hidden on small screens) navigates to the same path/hash without the query; it never calls the synth reset or clears storage. Unknown versions never call `loadPreset` or overwrite an existing valid saved patch. Native recovery verifies equivalent saved settings and zero synth writes.

Known valid links continue the existing autosave behavior through `loadPreset`. Opening without a previously applied known link leaves that currently saved patch in place; this action is not an undo/history feature. Edits saved while a link remains open are still superseded by that link on reload. Use the recovery action to resume loading saved settings without URL overrides. Preset identity/“modified” bookkeeping remains PR C.

No URL field can enable external audio. A partial mixer link preserves valid volume siblings but forces external input off. Serialization uses PR A's consent policy. No microphone permission request occurred in the native checks. Targeted synth reset, preferences and panel layout are unchanged.

## Regression and rejection evidence

- Existing URL tests remain, with the permissive `2junk` expectation explicitly changed to the approved fallback. PR #38's two malformed mixer startup regressions remain covered. Those failures were introduced by stricter brands in PR A; the older grouped `delay_time=50` failure predated A. These are distinct histories.
- Independently specified boundary tables enumerate every persistent contract leaf, every supported enum, numeric minima/maxima/fractional midpoint and values just outside both endpoints. Separate URL tables assert transport acceptance/fallbacks rather than deriving expected domains from production descriptors. Zero/false/scientific values, invalid booleans/enums, grouped delay, partial links and damaged serialization are covered.
- Persistence assertions isolate an otherwise valid record with external input enabled, and an otherwise valid record with an unknown key. Each repair is actually written once; reload sees the canonical record without another write. This closes gaps in PR A's tests without changing its production behavior.
- The merged PR #38 URL implementation fails four of the six new invalid grouped-delay cases through meaningful exception/value assertions. Ten isolated mutations also fail: numeric-prefix parsing, omitted domain checks, ignored v0 group gates, admitted unknown versions, reset v1 siblings, unsafe writer, external-input enablement, restored clearing timer and omitted consent/unknown-key repair persistence. No import/compilation failure is counted as rejection. [Retained rejection results](settings-validation-b-mutations.json).

Reproduce with `node scripts/settings-url-mutations.mjs <output.json>`. The script uses isolated archives and leaves working production files untouched.

## Validation

Complete quality gate: **1,235 application tests across 72 files**, **179 DSP/runtime checks**, **ten generated asset/offline checks**; TypeScript/React lint, CSS lint, app and test types, production build, filter distribution/licensing and byte-for-byte reproducible WASM all pass. Static audio baselines, audio assets and DSP code are unchanged.

Native production Chromium **143.0.7499.4** passed 18 startup cases at actual **44,100 / 48,000 / 96,000 Hz**: malformed grouped delay, malformed noise/external volumes, unknown waveform/range, partial v1 zero/false/sibling values, a frozen factory link and an unsupported-version link at each rate. The 15 known links also passed reload and real UI clipboard-share → v1 startup with equal persisted settings. Three partial links remained intact after an observed 11 seconds. The three unknown links recovered without the query, preserving their hash and saved patch with no synth writes. All initialized three persistent oscillators with finite frequency/detune/gain AudioParams and WASM filter readiness. [Retained native results](settings-validation-b-native.json).

Reproduce with a fresh production preview in `VOICE_APP_URL`, an isolated autoplay-enabled CDP Chromium in `VOICE_BROWSER_URL`, and `node scripts/settings-url.check.mjs <output.json>`. The driver waits for observed page loads and UI/filter readiness, excludes its own setup writes, intercepts the clipboard and microphone, and mutes the output sink. These are settings startup/routing checks, not listening, oscillator calibration or physical MIDI measurements. Generated service-worker/cache validation passes; this work does not claim a new manual multi-browser offline-upgrade qualification.

## Remaining findings and boundaries

PR C still owns preset application/export, preference/panel validation and preset identity bookkeeping. The unused countdown UI/hook components are retained; comprehensive dead-file cleanup belongs to the deferred read-only audit, not this PR. Shared note timestamps, native filter measurement intermittence, reference-derived stress bounds, recorder/startup harness improvements, sonic/hardware fidelity, physical MIDI, Firefox/Safari, factory/custom LO listening and all other manual release checks remain outstanding. No DSP, oscillator scheduling, factory preset, microphone policy, preference or panel behavior was changed.
