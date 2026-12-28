# Phase 7 B — safe, versioned and durable shared links

Status: **Phase 7 COMPLETE** following independent approval and merged PR #40 (`dc814c0`). PRs #38/#39/#40 complete A/B/C; final merged baseline: **1,307 application tests / 76 files, 179 DSP/runtime checks and ten offline checks**. Historical implementation/review evidence below is retained. Manual release qualification remains outstanding.

Status: merged in PR #39 (`9c92a7d`). The [Phase 7C report](settings-validation-c-implementation.md) supersedes the remaining C work and documents consumed-link recovery/focus follow-ups. The measurements below remain historical PR #39 evidence.

Implemented from merged PR #38 (`3d6b147`), 2026-12-27. This is the approved URL boundary work. PR A's settings descriptors, primitive validators, canonical defaults and Zustand ownership remain authoritative. PR C subsequently completed Phase 7.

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

The independent REQUEST CHANGES review at `ddca462` exposed two implementation regressions: durable links still overwrote later edits on every reload/remount, and the unstyled notice/button could be covered by the instrument/footer. The old autosave/reapply policy is superseded by the corrected entry lifecycle below. Preset identity/“modified” bookkeeping remains PR C.

No URL field can enable external audio. A partial mixer link preserves valid volume siblings but forces external input off. Serialization uses PR A's consent policy. No microphone permission request occurred in the native checks. Targeted synth reset, preferences and panel layout are unchanged.

## Regression and rejection evidence

- Existing URL tests remain, with the permissive `2junk` expectation explicitly changed to the approved fallback. PR #38's two malformed mixer startup regressions remain covered. Those failures were introduced by stricter brands in PR A; the older grouped `delay_time=50` failure predated A. These are distinct histories.
- Independently specified boundary tables enumerate every persistent contract leaf, every supported enum, numeric minima/maxima/fractional midpoint and values just outside both endpoints. Separate URL tables assert transport acceptance/fallbacks rather than deriving expected domains from production descriptors. Zero/false/scientific values, invalid booleans/enums, grouped delay, partial links and damaged serialization are covered.
- Persistence assertions isolate an otherwise valid record with external input enabled, and an otherwise valid record with an unknown key. Each repair is actually written once; reload sees the canonical record without another write. This closes gaps in PR A's tests without changing its production behavior.
- The merged PR #38 URL implementation fails four of the six new invalid grouped-delay cases through meaningful exception/value assertions. Ten isolated mutations also fail: numeric-prefix parsing, omitted domain checks, ignored v0 group gates, admitted unknown versions, reset v1 siblings, unsafe writer, external-input enablement, restored clearing timer and omitted consent/unknown-key repair persistence. No import/compilation failure is counted as rejection. [Retained rejection results](settings-validation-b-mutations.json).

Reproduce with `node scripts/settings-url-mutations.mjs <output.json>`. The script uses isolated archives and leaves working production files untouched.

## Validation

Initial, pre-review quality gate: **1,235 application tests across 72 files**, **179 DSP/runtime checks**, **ten generated asset/offline checks**; TypeScript/React lint, CSS lint, app and test types, production build, filter distribution/licensing and byte-for-byte reproducible WASM all pass. Static audio baselines, audio assets and DSP code are unchanged.

Native production Chromium **143.0.7499.4** passed 18 startup cases at actual **44,100 / 48,000 / 96,000 Hz**: malformed grouped delay, malformed noise/external volumes, unknown waveform/range, partial v1 zero/false/sibling values, a frozen factory link and an unsupported-version link at each rate. The 15 known links also passed reload and real UI clipboard-share → v1 startup with equal persisted settings. Three partial links remained intact after an observed 11 seconds. The three unknown links recovered without the query, preserving their hash and saved patch with no synth writes. All initialized three persistent oscillators with finite frequency/detune/gain AudioParams and WASM filter readiness. [Retained native results](settings-validation-b-native.json).

Reproduce with a fresh production preview in `VOICE_APP_URL`, an isolated autoplay-enabled CDP Chromium in `VOICE_BROWSER_URL`, and `node scripts/settings-url.check.mjs <output.json>`. The driver waits for observed page loads and UI/filter readiness, excludes its own setup writes, intercepts the clipboard and microphone, and mutes the output sink. That original driver used DOM activation, so it did not establish physical pointer clickability. The trusted-input re-review below supersedes it for that claim. These are settings startup/routing checks, not listening, oscillator calibration or physical MIDI measurements. Generated service-worker/cache validation passes; this work does not claim a new manual multi-browser offline-upgrade qualification.

## Remaining findings and boundaries

PR C still owns preset application/export, preference/panel validation and preset identity bookkeeping. The unused countdown UI/hook components are retained; comprehensive dead-file cleanup belongs to the deferred read-only audit, not this PR. Shared note timestamps, native filter measurement intermittence, reference-derived stress bounds, recorder/startup harness improvements, sonic/hardware fidelity, physical MIDI, Firefox/Safari, factory/custom LO listening and all other manual release checks remain outstanding. No DSP, oscillator scheduling, factory preset, microphone policy, preference or panel behavior was changed.


## REQUEST CHANGES corrections after `ddca462`

The maintainer supplied the independent review through the development conversation. Repository-retained reproduction is separate from that report: against the isolated `ddca462` production build, a trusted UI keyboard edit moved main volume from 0 to 0.05; reload restored 0. At 1440×789, 1366×768, 1280×720, 1024×768 and 800×600, the old recovery button center failed hit-testing or was outside the viewport. The old target was only about 7.8 px high, with no explicit focus style or live status. At 1920×1080 and 390×844 its center was reachable, but it was still undersized. [Historical native observations](settings-validation-b-rereview-historical.json). New unit tests also reject the reviewed parser's oversized-token regex/trim work without relying on wall-clock thresholds.

### History-entry lifecycle

`history.state.__minimoogSharedLink = {version: 1, url: pathname + search}` is metadata about successful application, never a patch snapshot or second settings store. Path/query identity is exact; fragments are omitted because they do not affect decoding. Unrelated object properties are preserved. A non-object/non-plain history container is left untouched with a warning.

| Event | Behavior |
| --- | --- |
| Supported patch on a fresh entry | Decode/validate normally, call the existing `loadPreset`, then mark only after it returns successfully. Throwing application leaves the entry unmarked and retryable. Existing autosave stays at the existing store boundary. |
| Reload, controller-change app-update reload or full React remount of that same marked entry | Skip URL application. Initialization still validates existing persisted settings using PR A. Never rewrite the original URL patch over later saved edits. |
| Open without this link → Back | Recovery makes a clean path/hash entry without deleting settings or unrelated storage. Browser Back returns to the original marked entry; it does not reapply the link. |
| Fresh navigation or new tab using a copied original URL | New entry metadata is unmarked: apply the original patch again. This is deliberately not a global per-URL/sessionStorage flag. Browser entry duplication/restoration follows whether the browser preserves entry metadata; copying URL text alone never copies it. |
| Different path/query on an entry | An old marker does not match the new identity. Apply the newly specified patch. |
| Unsupported version, empty or tracking-only query | No patch application or successful-application marker. Unsupported wording says no settings **from the link** were applied; it makes no assumption that a saved patch exists. |
| Copy settings | Validate/serialize the **current** live store as v1. Do not copy the unchanged address-bar patch as though it contained later edits. |

History reads/writes are contained. If the history API fails, the patch may still apply, but the notice explicitly warns that reload protection is unavailable. A hook-local identity ref prevents StrictMode's repeated effect setup from applying twice during that mount. It contains no patch data and provides no cross-remount/document guarantee when history is unavailable. No timer, module-wide application flag, navigation framework or extra persistent store was added.

A successful application is not a guarantee of successful storage. The hook compares validated current settings with the existing persisted record without writing another record. Denied reads, a missing record or a readable older record after a failed save produce a persistence warning. This is a point-in-time observation, not a guarantee of future storage availability. The normal notice always qualifies separate edit saving with “when storage is available.” If storage becomes unavailable, a retained entry marker cannot restore unsaved edits; a new document may initialize from the ordinary startup/default patch. Users must copy/export edits before leaving. No claim of edit durability is made for denied storage. Existing startup repair and external-input-off policies remain intact.

### Recovery layout and numeric cost

The notice is in normal document flow **above** the instrument, clear of the fixed footer. It wraps at narrow widths with explicit 16 px text / 1.5 line height, a 44 px minimum button height, padding, contrast and a 3 px `:focus-visible` outline. The polite atomic `role=status` region contains only message paragraphs; the native button is outside it and remains in keyboard tab order. Both supported and unsupported notices are checked.

`parseCompleteNumber` rejects raw tokens longer than **64 UTF-16 code units before trim or the decimal regex**. The supported decimal/sign/fraction/exponent grammar and finite/range contract are unchanged for ordinary tokens. The exact limit is accepted. Tests count regex/trim calls for oversized valid-looking and malformed strings, rather than asserting elapsed time. URL parsing/allocation still necessarily scales with total input length; this correction bounds the numeric grammar work, not all browser URL handling.

Invalid **present** `effects_enabled` deliberately falls back to **true**, the transport compatibility default. Previously every non-`true` spelling became false. Valid `true`/`false` and missing-group semantics are unchanged; explicit `v=0` is checked against every frozen unversioned fixture. This invalid-input behavior is intentional, not preservation of the old coercion bug. Current-patch reconstruction tests repair malformed leaves while preserving valid zero/false/fractional siblings.

### Corrected verification and limits

Final complete gate: **1,256 application tests / 73 files**, **179 DSP/runtime checks**, **ten asset/offline checks**, lint/CSS/app/test types, production build, filter distribution/licensing and byte-for-byte reproducible WASM. Static baselines and DSP/preset/control mappings remain unchanged.

[Updated rejection evidence](settings-validation-b-rereview-mutations.json) retains the merged-PR-38 historical delay rejection, reviewed hook/parser rejection and 15 targeted mutations. New mutations reject global application flags, dropped unrelated history properties, premature marking, omitted token bounds and discarded current-patch siblings. Assertion failures, not import/compile errors, establish rejection. The ordinary tests additionally cover failed application/retry, both history failure paths, primitive history containers, denied reads, failed saves with older readable storage and StrictMode.

[Corrected production Chromium 143.0.7499.4 evidence](settings-validation-b-rereview-native.json) has **144 observations** at actual 44,100 / 48,000 / 96,000 Hz: 126 layout/input cases (seven required viewports × two statuses × pointer/Enter/Space × three rates), plus edit/reload, current-setting copy, recovery/real Back with unrelated storage preservation, fresh navigation, an independent new tab and an app-update reload at each rate. Every recovery action uses trusted CDP browser input, center hit-testing and visible geometry; keyboard paths traverse Shift-Tab/Tab and verify focus outlines. No `element.click()` is used as physical-click evidence. Notice/instrument/footer bounds do not overlap in the tested states. No tolerances were relaxed.

The app-update fixture serves identical corrected application assets under two distinct service-worker release/cache identities, then accepts the real waiting worker via the app's update button. `controllerchange` causes an actual document reload and preserves both marker and edited settings. This verifies the reload lifecycle, not a claim that an already unmarked historical app retroactively gains a marker. Power-on checks use trusted pointer input and verify actual sample rate, three persistent finite oscillators/gains and WASM filter readiness. The muted output is not listening verification.

Reproduce after `npm run build`: isolated Chromium in `VOICE_BROWSER_URL`, production preview in `VOICE_APP_URL`, `node scripts/settings-url-review.check.mjs <output.json>`. The harness uses a local port 5226 for its service-worker fixture. For historical reproduction, serve the isolated `ddca462` build and add `--historical`. Mutations: `node scripts/settings-url-mutations.mjs <output.json>`. The initial native artifact is retained as pre-review evidence; it did not test later edits or physical clickability.

PR #39 remains open for focused independent re-review. PR C, manual listening, physical MIDI, Firefox/Safari, harness and all previously deferred technical work remain outstanding.
