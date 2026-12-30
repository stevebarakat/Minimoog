# Phase 7 C — presets, preferences, layout and identity

**Subsequent approved UI policy (2026-12-30):** the isolated
[preset-origin feedback change](preset-origin-feedback.md) retains origin metadata
through ordinary sound edits and derives Active/Modified using this report's
validated partial matcher. Known mismatching IDs may now survive reload as
modified origins; unknown IDs, URL application and synth-repair boundaries remain
invalidating. This supersedes the ordinary-edit identity-clearing policy below;
historical review findings and measurements are preserved.

Status: **Phase 7 COMPLETE** following independent approval and merged PR #40 (`dc814c0`). PRs #38/#39/#40 complete A/B/C; final merged baseline: **1,307 application tests / 76 files, 179 DSP/runtime checks and ten offline checks**. Historical implementation/review evidence below is retained. Manual release qualification remains outstanding.

Implemented from merged PR #39, main `9c92a7d`, following the approved A/B/C settings-validation proposal. Phase 7's scoped boundaries are complete following independent approval and merged PR #40. Later phases and manual release qualification remain open.

## Boundaries and compatibility

| Boundary | Implementation and invalid-value policy |
| --- | --- |
| Preset conversion | `presetConversionUtils.ts` maps known preset fields to the existing settings contract. Missing groups remain absent. Invalid present leaves fall back to canonical defaults. Present nested objects preserve valid current siblings; callers may supply the current patch as the reconstruction base. Non-record roots become empty patches. |
| Preset application | `loadPreset(unknown, optionalPresetId)` validates again at the store boundary using `validateSettingsPatch`. Nested partial roots are completed from safe current settings before merging. Unknown/runtime/action/options/identity fields cannot enter through a patch. Existing runtime state and note ownership remain in Zustand. |
| Preset export | Validate/reconstruct all persistent settings before creating the export object or formatting clipboard text. Damaged null, non-finite and malformed subtrees recover safely; valid zero/false/fractions survive. The existing development-only JavaScript text export remains inert text. No executable import, evaluator or importer was added. |
| Four preferences | `uiSettingsContract.ts` uses the shared boolean/plain-record primitives and existing preference defaults. Only actual booleans are accepted; false survives. Read repair and save validation strip unknown fields. |
| Effect panels | One known-ID definition (`delay`, `reverb`); open state remains a JSON array/Set adapter. Position records require both own x/y values to be finite numbers. Invalid pairs/unknown IDs are dropped independently; valid other panels, negative and fractional positions survive. No arbitrary coordinate clamp or layout redesign. |
| Separate UI persistence | Existing `minimoog:options`, `minimoog:effects-open`, `minimoog:effects-positions` keys and JSON formats remain separate from synth persistence. Present damaged records are repaired once when writes succeed. Absent records use defaults without forced writes. Denied getters/reads/writes are contained. |

`validateSettingsPatch` reuses `SETTINGS_FIELDS` and shared primitives; it is the partial-patch adapter to the same domain contract, not a new schema system. Brands, numeric ranges, oscillator saved ±12 support and control mappings are unchanged. External input cannot be enabled by presets/URLs/exports. A filter-only partial patch does not overwrite unrelated live state; a supplied mixer group uses the existing external-input-off policy.

All **35 production factories**, canonical/startup settings and the **development starter** retain PR A's unchanged golden fixtures. A second fixture, `preset-exports.json`, was captured using the unchanged converter in an isolated archive of `9c92a7d`, before comparison with the candidate. It freezes valid exported data for all 35 factories plus the starter. No factory definitions or old fixtures were regenerated to obtain passing results.

Complete historical presets keep the former effects-enabled and configured missing-effect defaults. Newly supported partial presets leave missing settings alone. The historically broad `oscillators` container retains valid persistent fields and their final precedence, while runtime-only/unknown fields are rejected. This avoids silently dropping valid custom source-defined fields such as master tuning or main volume. There is still no executable import UI.

## Preset identity and reset outcomes

Zustand owns one optional runtime `presetId` display field. It is explicitly excluded from persisted synth settings, URLs and preset export; input cannot set it. The existing `lastLoadedPresetId` string key remains a guarded hint, never an audio-state source. No second patch snapshot or store was introduced.

Factory identity compares only the validated sound fields defined by that partial preset, including its historical transport defaults. Omitted settings and classified performance/utility controls do not constrain the name. The original `1235933` complete-state policy was incorrect and is superseded by the REQUEST CHANGES correction below. The same partial matcher validates legacy IDs against actual settings without restoring audio values from metadata.

Genuine edits to preset-defined sound fields clear the identity; no-op setters, note ownership, power state and preference/layout changes do not establish a new patch identity. URL application clears identity even when values happen to match a factory. Synth recovery invalidates the hint before repaired settings enter state, including a runtime repair signal if identity removal fails. Storage failures never turn an otherwise successful preset application into a false load error. Sorting uses a copy of imported factory data. The dropdown exposes the selected name or “Modified patch.”

Reset attempts both existing removals independently and reports each result. The ErrorBoundary distinguishes synth-cleared/identity-failed, identity-cleared/synth-failed and both-failed outcomes. Only a complete reset automatically reloads; after synth-only success, a separate Reload action is offered. Preferences/layout are never cleared. The old boolean reset API remains compatible for existing callers; the UI uses the detailed result.

## Focused PR #39 follow-ups

The **maintainer-supplied independent review of `f8619c3`** is conversation-provided evidence, not measurements rerun by this branch. It independently completed the **44.1 kHz** service-worker update, and identified the forward-focus/keyboard and consumed-link gaps addressed here. No independent 48/96 kHz completion or raw independent artifacts were supplied. PR #39's [retained repository results](settings-validation-b-rereview-native.json) include 48/96 kHz; those remain repository-run evidence. The new C results below are also repository-run, not relabeled independent results.

### Consumed links

A successful entry marker now also carries a document identifier, distinct from URL identity. This metadata contains no settings. Reloads with a valid saved patch continue to preserve edits. If a new document has no valid readable saved patch, it reapplies the shared patch instead of silently retaining the startup preset. A React remount within the same document keeps live edits even when storage is unavailable. Older markers remain compatible; normal saved-patch protection does not require their document field. A document token avoids relying only on clocks that privacy modes may round.

A notice loaded from saved settings explains when those settings differ from the original address-bar patch and that Save Settings shares the current patch. Future saving is always conditional on storage availability. Missing/denied persistence does not magically restore unsaved edits: recovery can restore the link's specified fields, not lost edits. Partial v1 links retain their documented missing-field semantics; full generated links carry the complete patch. History read/write limitations remain explicit warnings.

Tests strengthen path-plus-query identity, current-patch validation/sibling preservation, actual history/persistence warnings, and recovery's lack of storage mutation. Native recovery compares all storage records, including preferences and panel metadata, before/after navigation.

### Native focus and timeout investigation

The harness starts inside the document and reaches recovery with **forward Tab**, never Shift-Tab from the first focusable element. Each run owns a fresh browser target and brings it to the front. No production focus policy was changed.

A repository run reproduced a timeout in **preparatory volume editing**, before the new-tab check, not in the recovery button's Enter/Space activation. [Retained failure diagnostics](settings-validation-c-keyboard-timeout.json) show that the Power switch label owned focus after the attempted knob focus. The existing rocker schedules a focus callback after clicking; this source path is consistent with the observed race. The retained phase label was from the preceding layout iteration; the failing call stack and preceding successful rows located the actual step. Harness phase reporting is now more precise.

Input preparation now observes stable knob focus over animation frames, and checks the control is enabled, before sending ArrowRight. This adds no fixed sleep and changes no numeric tolerances. Recovery keyboard tests still demonstrate actual forward-Tab access and trusted Enter/Space activation, rather than substituting `element.click()`. Failure artifacts include URL, active element, document focus and recent trusted events. The corrected full run passes; this is not a claim that every future browser/AT focus scenario is qualified or that the independent review's separate timeout has identical causation without its raw trace.

## Verification

Complete quality gate: **1,299 application tests / 76 files**, **179 DSP/runtime checks**, **ten generated asset/offline checks**, TypeScript/React and CSS lint, app/test types, production build, filter distribution/licensing and byte-for-byte reproducible WASM. Static audio baselines and audio assets are unchanged.

[Boundary mutation evidence](settings-validation-c-mutations.json): four historical implementations reject on real assertions (wrong preference types, shallow preset application, damaged exports, consumed-link loss), plus twelve targeted mutations covering booleans, known panel IDs, finite coordinates, nested siblings, runtime injection, identity clearing, factory sorting, partial reset, missing-patch recovery, marker path identity, history warnings and destructive recovery. The inherited URL rejection checks also pass [separately](settings-validation-c-url-mutations.json). Compile/import errors do not count as rejection.

[Production C evidence](settings-validation-c-native.json): **18 cases** across actual 44,100 / 48,000 / 96,000 Hz cover malformed/valid UI records, malformed JSON, denied storage, reload, compiled preset selection, actual edits and modified identity, safe current-setting sharing, saved-edit notice, and consumed-link recovery after deleting or denying the saved record. Three persistent finite oscillators/gains and WASM filter readiness are checked. Malformed presets and damaged developer export are exercised through the real converter/store/component in tests; production has no executable preset importer and the developer export button is not claimed as a production UI feature.

[Corrected native link matrix](settings-validation-c-links-native.json): **144 observations**, including 126 trusted pointer/Enter/Space actions across the seven requested viewports and all three rates, real Back, fresh entry/new tab, current-setting copy and real service-worker controller-change reload. Normal edit protection survives; all storage records are preserved by recovery. App-update fixtures use the current corrected application under two worker/cache identities; this is repository verification of the lifecycle, not an independent deployment certification.

Reproduce with ordinary gate commands. Native: a fresh production preview in `VOICE_APP_URL`, isolated autoplay-enabled Chromium CDP in `VOICE_BROWSER_URL`, then `node scripts/settings-boundaries.check.mjs <output.json>` and `node scripts/settings-url-review.check.mjs <output.json>` sequentially (they share test storage). Mutation commands: `node scripts/settings-boundaries-mutations.mjs <output.json>` and `node scripts/settings-url-mutations.mjs <output.json>`. Outputs are muted; these runs do not establish listening quality, hardware behavior or screen-reader announcements.

## Release qualification still outstanding

Manual fragment-only navigation/Back behavior, shared-notice layout optimization and VoiceOver/NVDA verification are explicitly deferred. Existing physical MIDI, Firefox/Safari, factory/custom LO listening, hardware calibration, native measurement reliability, recorder/startup harness work, DSP/scheduling/sonic-fidelity tasks and later-phase UI/accessibility work remain outstanding in the release checklist. This PR does not add mobile support or change DSP, oscillators, presets or musical control mappings. Stop for independent review; do not merge automatically.

## REQUEST CHANGES at `1235933`: partial-preset identity

The maintainer-supplied independent review reported 790/1,225 ordered transitions incorrectly labeled Modified, ten unnamed fresh presets, and utility/performance interference. These are reviewer-reported counts; the new repository transition matrix independently rejects the historical complete-state comparison.

Identity now compares only the validated patch defined by the selected factory, including historical effect defaults. Missing nested siblings are completed from the current state for comparison, not canonical defaults. Omitted roots are never identity constraints. The same matcher validates stored IDs on reload and determines whether a write genuinely invalidates the current name. No patch snapshot is stored. URL application and corrupted-synth repair still invalidate identity explicitly.

Classification: pitch wheel is transient performance; tuner, main-output enable, aux output (enable/volume) and external input (enable/volume) are utility/consent controls and excluded. Modulation wheel is a preset-defined sound control, as are tuning, glide, oscillator/mixer sound settings, filter/envelopes, LFO/modulation and effects. These affect identity only when defined by the preset. Unchanged writes preserve identity. Genuine defined sound edits clear it. The earlier complete canonical-resolved matching policy above is superseded.

Regression coverage includes all 1,225 ordered transitions, all 35 fresh selections, repeated selections, omitted non-default effects, utility/performance writes, sound edits, and legitimate/stale reload identity. Assertions specifically reject missing historical delay defaults, external-input admission and missing reload after a complete successful reset. The selector's accessible name includes the name or Modified patch; manual VoiceOver/NVDA remains deferred.

Native shutdown no longer awaits a response from the target being destroyed through its own attached connection. The harness navigates away and closes its socket; successful runs must return exit code zero. Audio, preset contents, patch application, URL, preferences, panels and reset semantics are unchanged.

Corrected validation: **1,303 application tests / 76 files**, **179 DSP/runtime checks**, **ten asset/offline checks**, lint/CSS/app/test types, build, distribution/licensing and reproducible WASM pass. [Twenty rejected historical/targeted variants](settings-validation-c-identity-mutations.json) include the reviewed matcher and all three previously surviving mutations. [Native boundary verification](settings-validation-c-identity-native.json) passes 18 cases at actual 44.1/48/96 kHz and exits with code zero. The native link/update matrix is retained separately in `settings-validation-c-identity-links-native.json`. Manual VoiceOver/NVDA and prior deferred work remain open.

Internal saves now persist external-input consent as off, consistent with the existing startup/export policy. This prevents a legitimate session-only utility toggle from triggering a corruption-style identity repair on its next reload. Live input is unchanged; legacy malformed-record repair invalidation remains intact. The utility regression asserts identity again after reload.

For completeness, main volume and effects master enable/volume are sound controls; oscillator mode/keyboard-tracking switches, noise mixing, decay/glide switches and all filter/loudness envelope fields are also sound controls when preset-defined. Aux enable/volume remain utility controls. Exclusion changes identity metadata only, not their routing or audible effects.

Both native scripts returned exit code zero. The link/update matrix precedes the final session-consent serialization adjustment; the boundary suite was rerun on the final production bundle, while the utility reload assertion exercises that adjustment directly.

## Startup identity persistence follow-up after `64eb339`

The maintainer-supplied independent review and verified scratch fix identified that a fresh configured startup preset had an in-memory ID but no stored ID. A first utility write saved the patch without saving its retained identity, so reload lost the name. `setWithSave` now persists the resulting ID after its existing invalidation decision, whether retained or cleared. Matching, partial application and audio behavior are unchanged.

Regressions start with no synth or identity record and check pitch bend/release, tuner on, main output off and genuine sound edits through reload. The mutation removing the retained-ID write is rejected. Native trusted pointer checks repeat those four flows at actual 44.1/48/96 kHz: twelve successful production reload cases, with normal script exit. Evidence: `settings-validation-c-startup-native.json` and `settings-validation-c-startup-mutations.json`; reproduction: `node scripts/startup-identity.check.mjs <output.json>`.

The visible **Aux Output** switch is wired to **effectsEnabled**, the effects master, intentionally a preset-defined sound parameter. It is distinct from the separate **auxOutput.enabled/volume** utility settings excluded from identity. This follow-up changes neither classification nor UI wiring. All previously recorded non-blocking test observations and deferred qualification remain retained above.

Complete gate: 1,307 application tests / 76 files, 179 DSP/runtime checks, ten asset/offline checks, lint/CSS/app/test types, build, distribution/licensing and reproducible WASM pass.
