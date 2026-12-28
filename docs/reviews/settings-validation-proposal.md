# Phase 7 settings-validation proposal

Status: **Phase 7 COMPLETE** following independent approval and merged PRs #38/#39/#40 (main `dc814c0`; 1,307 application tests / 76 files, 179 DSP/runtime and ten offline checks). Manual release qualification remains open. [Implementation evidence and A/B/C boundaries](settings-validation-a-implementation.md). The proposal checkpoint below is historical. Baseline main `d940cf9`, independently approved merged PR #37 (`30a9ac3` implementation). Phase 6 is complete. This branch contains the permitted delay test/documentation corrections and a read-only settings investigation.

## Phase 6 closure and PR #37 review

PRs #29/#36/#37 complete the scoped filter lifecycle/ownership, coefficient-rate and delay safety work. WASM source/binary/checksum/distribution rebuilding and reproducibility were completed for the filter changes; PR #37 changed only the delay's executable bytes and reverified unchanged WASM. No pending rebuild is required merely because the delay is JavaScript. Manual release qualification, scheduling defects, harness reliability and deferred sonic work remain separate.

Maintainer-supplied independent review of PR #37 at **`30a9ac3`** reports: **12.8 million samples exactly matched an independent unbounded-history delay reference across ten rates**; **6.1 million samples / 987 tap edits matched historical main at 44.1k**; production-app timing verified to exact sample positions; current, older and legacy service-worker upgrades passed; native fallback worked when the delay module failed to load. These are **reviewer-reported**, not measurements reproduced here. Raw independent scripts/artifacts were not supplied. Repository-retained PR #37 evidence remains separately linked in [the implementation report](delay-buffer-implementation.md): 512,000 historical-equivalence samples, 48 native offline cases, production-app RMS/lifecycle observations, panic/tails and current/legacy upgrade runs. The review's exact-sample app measurement must not be relabeled as the repository's analyser-window measurement.

### Authorized delay test corrections

Invalid-time retention now compares against an untouched peer **through half a second of subsequent processing**, beyond the .1-second first tap and multiple repeats. This catches rejected edits that nevertheless clear storage or corrupt the read-head phase. Twelve dry/wet cases at three rates cover dry-only, wet-only, complementary and non-complementary gains, with separate input and delayed impulse frames. Existing numerical tolerances are unchanged.

The three targeted wrong implementations—clear buffer on invalid time, reset read head on invalid time, omit the wet contribution—fail meaningful assertions. [Mutation evidence](pr37-followup-mutations.json). The old correctly sized single-add wrap can be behaviorally equivalent for valid taps; tests reject incorrect behavior, not a required source spelling. Full DSP/runtime suite passes **179 checks** (167 + 12), including the five prior filter review tests. No production delay edits.

## Ingestion inventory

| Boundary | Existing path and validation | Exposure |
| --- | --- | --- |
| Shared URL | `urlUtils.ts` → `useURLSync` mount effect → `loadPreset` → save synth settings | Group-gated, unversioned; numeric parseFloat/parseOrDefault, throwing branded constructors and unchecked enum casts. URL load exceptions escape into React error boundary. |
| Synth persistence | `typedStorage.ts` JSON deserialize → `createInitialState` at module/store creation | JSON syntax catch only; top-level saved object replaces the entire default persistent shape. Nested null/partial/wrong-type data survive or crash startup. |
| User preferences | Separate `minimoog:options` storage, `loadUserSettings`, `setOptions` | Nullish defaults for four booleans, but non-null wrong types survive. |
| Effects UI persistence | `effects-open`, `effects-positions` JSON/Set conversion and load helpers | Set members, panel names and coordinate field shapes are not validated. Not synth audio settings; need small dedicated records using the same primitive rules. |
| Factory presets | Compiled `data/presets.ts` → converter → `loadPreset`; configured default preset if no saved synth state | TypeScript helps checked-in code but is not runtime validation. Some branded fields throw; oscillator/mixer subtree is spread directly. |
| User-created presets | SavePreset converts state to JavaScript preset text and writes clipboard; user can add source definitions | No discovered file-upload/JSON preset import UI or separate user-preset database. Do not invent an importer or execute pasted JS. Any future import must enter the same boundary. |
| Serialized/exported settings | URL serializer/copy/share; preset converter/export; synth actions persist state after edits | Serialization is not validation; NaN/Infinity become JSON null, null numeric fields can break `.toString()` URL export. |
| Preset identity | Raw `lastLoadedPresetId` localStorage in dropdown | Initial read and clear can throw; list sorting mutates imported array when “All” selected; identity is not synchronized with edits/URL loads. |
| Runtime actions | `setWithSave`, nested oscillator/mixer setters, `loadPreset(Partial<SynthState>)` | Some numeric actions use branded constructors, others spread unchecked values; loadPreset shallow merges nested objects and preserves only runtime/options roots. |

No additional settings importer was found in the examined source paths/JSON parsing, storage and clipboard callers. Connected external consumers are not inferred from TypeScript types. Runtime AudioContext, active-note ownership and action functions must never be accepted from storage/URLs/presets. Preserve existing startup/URL external-input-off and microphone consent policy; validation must not auto-enable external audio.

## Reproduced findings and severity

[Native browser/source characterization](settings-ingestion-evidence.json), [reproduction driver](settings-ingestion-probe.mjs): isolated Chrome pages, current Vite source, fresh storage before startup. This is startup/state verification, not rendered audio or physical-browser release certification. Early navigation-sensitive fixture captures were excluded; final cases use separate pages seeded before app startup.

| Finding | Current result | Severity |
| --- | --- | --- |
| `?delay_enabled=true&delay_time=50` | Error boundary: “Filter envelope must be between 0 and 10, got 50”. The exception occurs in URL decoding before delay DSP validation can help. | High: unusable startup from external input |
| `?delay_time=50` alone | Ignored: `delay_enabled` group gate absent. Reported shorthand must include the enabling group to reproduce. | Compatibility detail, not a second DSP defect |
| Complete saved synth object, `oscillator1.volume:null` | UI still renders and state retains null. This revalidates the recorded legacy persistence defect; PR #26 protects URL volume decode, not saved JSON. | Medium: damaged control/patch and export risk |
| Saved `{}` | Store initialization throws reading missing `mixer.external`; blank page before normal UI recovery. | High: persistent startup failure |
| `mix_noise_enabled=true&mix_noise_vol=NaN` | parseFloat → NaN passes comparison-only constructor; UI loads unusable numeric state, persisted JSON contains null. JSON evidence represents NaN as null; the source path explains the conversion. | High: invalid external numeric state reaches controls/persistence |

Source-traced additional risks (not all independently rendered): infinity/out-of-range filter/effect/wheel numbers throw; parseFloat accepts trailing junk; unknown waveform/range/noise/filter enums are cast without validation; partial nested presets overwrite required siblings; wrong-type/null root/subtrees and persisted runtime-looking keys can corrupt initialization. Preference strings such as “false” are truthy; invalid panel metadata can be unusable. URL exporting damaged null numeric state can throw `.toString()`. Storage denial is generally caught by the typed storage wrapper, but raw preset identity access bypasses it. Do not label every source-traced risk as a separate reproduced native failure.

## Existing mechanisms and authoritative contract

Reuse the **PR #26 oscillator-volume decoder's approach**, not another competing schema system: complete decimal grammar (including signed/fractional/scientific notation), Number conversion, Number.isFinite, range validation and explicit fallback. Its shared-link missing/invalid volume default is **5**, independent of startup volume. Extract shared primitive rules and descriptor metadata, then let the existing decoder delegate without changing its tests/semantics.

Branded constructors currently reject by `<`/`>` only, so NaN and some wrong types pass. Keep brands as internal types; external validators must accept `unknown`, establish type/finite/range first, and never throw to apply untrusted data. Consolidate numeric boundaries so constructors, config metadata and ingress do not evolve incompatible copies. No zod/new schema library or broad Zustand refactor is necessary; the checklist's old zod prescription is a proposed implementation choice, not a dependency.

| Setting family | Proposed type/range authority | Defaults/compatibility |
| --- | --- | --- |
| Main/effects/aux/oscillator/noise/external volumes | Finite number 0–10; preserve fractions and zero | DEFAULT_SYNTH_STATE per leaf; URL oscillator volume retains 5. Config's external minimum .001 conflicts with existing brand/URL valid zero: preserve zero. |
| Filter cutoff | Finite -5…5 | Existing configured default 3.9; no Hz remapping |
| Filter emphasis/contour/envelopes, loudness envelopes, LFO rate, modulation mix, glide time, delay time/mix/feedback, reverb mix/tone | Finite 0–10 in **stored knob units** | Existing per-leaf defaults; delay DSP .001–2 seconds is a separate mapped domain. Do not store physical seconds in the knob field. |
| Pitch/mod wheel | Finite 0–100 | Existing defaults/contextual legacy defaults, preserve zero |
| Master tuning | Finite -12…12 | Existing mapping/default; no oscillator scheduling change |
| Oscillator frequency knobs | Approved PR A amendment: finite -12…+12 serialized domain; UI/config hints -12…12, OSC3 visible range narrower | `OscillatorState.frequency` is unbranded number and URL accepts finite out-of-visible values; retain approved OSC3 saved-value compatibility. Do not impose a new cap solely from UI hints. A stricter legacy range needs explicit product approval. |
| Waveform/range/filter/noise enums | Runtime oscillator union: triangle/tri_saw/sawtooth/rev_saw/pulse1/2/3; footage 32/16/8/4/2/lo; filter huovilainen; noise white/pink; LFO triangle/square | Config oscillator waveform lists include square and omit valid runtime variants. Resolve against runtime/factory fixtures; do not silently reinterpret square as a supported oscillator waveform. |
| Switches and four options | Actual boolean; URL adapter only exact “true”/“false” | Preserve false; invalid strings/numbers are not coerced by truthiness |
| Effects panel records | Known effect IDs; plain object with finite x/y coordinates; no arrays/null as records | Preserve existing valid positions; use existing layout constraints at presentation, not arbitrary synth-number bounds. |

DEFAULT_SYNTH_STATE is the canonical base patch; DEFAULT_USER_SETTINGS is the preference base. No-saved-state startup still applies configured DEFAULT_PRESET_ID as today. These are **different policies** from URL compatibility defaults and from the current selected patch. Confirm them explicitly before implementation; collapsing them into one guessed startup patch would change valid behavior.

## Validation boundaries and missing/invalid policy

Recommend a dependency-light settings contract module with field descriptors/primitive predicates and result diagnostics. Transport adapters parse URL text, JSON records or preset-format nesting into the same canonical fields; shared leaf validation determines type/range. Build a complete safe base for storage/startup, and a validated patch for URL/preset application. Plain object checks, own-key allowlisting and field-by-field nested reconstruction prevent null/array/wrong-shape/runtime keys from entering state. Avoid generic unsafe spreads/prototype keys.

- **Missing persisted leaves:** deep-fill canonical defaults, rather than substitute the entire saved object. Preserve every valid sibling. Invalid leaves use the same per-field fallback and report diagnostics; an invalid root becomes a safe default-backed patch. Empty/partial saved objects must not suppress required shape.
- **Missing URL/preset leaves:** maintain patch semantics and existing version-0 group/default behavior through a small compatibility adapter. Full valid existing links and all factory presets must round-trip unchanged. PR #26's missing-volume default stays 5. A new version-1 writer may encode fields independently, but do not make formerly ignored orphan parameters unexpectedly active without approved version semantics. Document/test all legacy group defaults before changing adapters.
- **Invalid present values:** recommend fallback (not clamp/throw), retaining valid siblings. For a URL/preset patch, recommended fallback is its defined transport compatibility default, otherwise the complete safe base field; never leave NaN/null behind or silently retain malformed saved state. Approval is needed for any change from existing legacy partial-link defaults.
- **Valid values:** preserve zero, false, fractions, signs and enum values; no `value || default`, parseFloat-prefix acceptance or lossy rounding. JSON numbers must be numbers (no coercing booleans/null/strings); URL numbers use complete grammar. Unknown fields are ignored with diagnostics; unknown versions must not destructively overwrite storage.
- **Recovery:** catch unavailable/malformed storage before store creation; offer a targeted reset/retry path that removes only synth-settings and stale preset identity as appropriate, preserving preferences/layout unless the user selects a broader reset. `clearSynthSettings` exists but no reachable corrupted-startup reset flow was found. Canonical repaired persistence should be written once only after successful validation, with failure contained; avoid partial overwrite during render or read-modify-write failure.
- **Output:** serialize only validated persistent fields, exclude AudioContext/keys/functions, validate export before formatting. Prefer `??` where absence is meaningful, while still checking invalid non-null values. Clipboard failures remain handled by existing toast/error paths.

## Versioning, presets and implementation boundaries

Keep unversioned URLs as version 0 with frozen current valid fixtures; add explicit version 1 to new links after approval. Decode known versions and keep valid links durable by removing the current 10-second history-clearing timer. Unknown-version policy should preserve the URL and current safe state with an actionable message. Do not use format versioning as permission to retune control mappings or rewrite presets.

A persisted version envelope is optional, not required for basic repair; if adopted, support existing bare objects as version 0 and write versioned canonical state only after successful migration. Preserve recoverable valid fields, log/report repairs without dumping private settings, and avoid repeated writes. Preferences and panel layout remain separate records sharing primitive validation, not forced into an audio-state schema. Factory definitions stay unchanged; validate their converter output and all 35 production presets (plus the development starter) with exact round-trip fixtures. User preset export remains source text; no executable-JS importer is introduced.

Suggested focused implementation order: (1) agree descriptor/default/legacy fixtures and validators; (2) safe startup persistence merge/recovery + null repair; (3) URL adapter/version/durability and shared primitive extraction; (4) preset conversion/application/export boundaries and bookkeeping. Guard raw identity storage operations, sort a copy, and mark selected presets modified on patch edits/URL application. Do not conflate a display identity with patch validation or add a second store/ownership model. Internal setter safety can delegate primitives where needed; broad store-action rewrites are unnecessary.

## Acceptance and approval decisions

Before implementation, freeze all current valid preset/link/default fixtures and missing/group semantics. Tests must cover missing/null/malformed JSON/arrays/strings/booleans/non-finite/out-of-range/junk/unknown enum fields at every ingress, valid zeros/false/fractions, leaf repair with sibling preservation, runtime-key stripping, storage denial and older versions. Historical rejection must include delay_time=50 grouped startup, saved {}, null oscillator volume, NaN persistence and invalid enum paths. Mutate finite checks, deep-fill, false/zero preservation and version adapters to prove meaningful failures.

Native production startup/controls at all three supported sample rates must verify valid AudioParams and UI usability, reset/reload recovery, repaired persistence, durable URL copy/reload and exact valid factory round trips. No autoplay note or manual listening claim is necessary for decoder correctness. Run the complete gate and relevant production/offline checks when production behavior changes. This branch runs lint and all **179 DSP/runtime tests**, plus the read-only startup reproductions and targeted delay mutations; it does not claim a new full application/release matrix pass.

Approval requested for the shared descriptor/adapter architecture, fallback rather than clamp/throw, source-specific missing defaults/version-0 preservation, canonical persistence repair/reset policy and version-1 durable links. Confirm oscillator legacy finite-frequency policy and any partial-link/default changes explicitly. **Stop here before production settings behavior changes.** Preserve all deferred DSP/timing/harness tasks and physical MIDI, Firefox/Safari, preset/custom LO and other manual release verification.


## Approved implementation sequence and amendments

PR A implements only shared primitives/descriptors, finite brands, safe persisted-state initialization, canonical repair/write-once and targeted recovery. Inspection of actual pitch conversion/clipping and compatibility fixtures establishes supported oscillator saved values at -12…+12, preserving OSC3 values outside visible ±8. The earlier unrestricted finite-domain suggestion is withdrawn. [Measured implementation](settings-validation-a-implementation.md).

PR B separately implements URL decoding/versioning/durability/serialization, preserving frozen valid version-0 group/default semantics. PR C handles presets, preferences, panels and identity bookkeeping. No schema library, broad store refactor, executable import or DSP change. The minimum guarded preset identity read in A is required for demonstrated storage-denial startup containment and does not implement C bookkeeping.


PR #38 pre-merge follow-up: stricter numeric brands introduced new startup exceptions for bare-parsed malformed URL noise/external volumes. The two callers now use existing parseOrDefault(..., 0), preserving legacy grouping/defaults and valid values. This is a narrow regression correction, not implementation of broader PR B. [Evidence and attribution](settings-validation-a-implementation.md#pr-38-pre-merge-malformed-mixer-url-correction).


## PR B implementation (approved scope)

Following merged PR #38 (`3d6b147`), the URL adapter now delegates domains to PR A, preserves frozen v0 gates/defaults, writes v1, validates before serialization and retains links across reloads. V1 missing fields retain safe current siblings; invalid present fields use transport-specific compatibility defaults. Unknown/duplicate versions apply nothing and offer query-only recovery preserving saved patches. Known links retain existing autosave behavior. External input stays off. [Implementation, intentional invalid-input differences and evidence](settings-validation-b-implementation.md).

The complete gate passes 1,235 application tests / 72 files, 179 DSP/runtime checks and ten offline checks. Historical grouped-delay rejection, ten mutations and production Chromium startup/reload/share/recovery at actual 44.1/48/96 kHz are retained. PR B awaits independent review; PR C, deferred technical work and manual release verification remain open. Earlier investigation tables describe the pre-implementation state, not current unresolved URL defects.


### PR #39 independent-review amendments

The maintainer approved a history-entry-scoped application marker after REQUEST CHANGES at `ddca462`. Supported patches apply once per matching path/query entry, only marking after successful application; reload/app-update reload/Back retain persisted edits. Fresh entries apply again. History/storage failure limitations are explicit, with no second settings store. Recovery now sits above the instrument with readable, keyboard-accessible controls and live status. Numeric text is bounded at 64 characters before regex work. Invalid present effects-enabled falls back to true intentionally. [Corrected behavior, reproduction, mutation and trusted native input evidence](settings-validation-b-implementation.md#request-changes-corrections-after-ddca462).


## PR C implementation

Following merged PR #39 (`9c92a7d`), the remaining preset conversion/application/export, four preferences, effect panel records and preset identity boundaries are implemented through the shared contract/primitives. Valid historical factory/starter states and exports are frozen unchanged. Identity is guarded display metadata in the existing store; no second patch state or schema dependency. Partial reset feedback reports the actual removals.

Focused PR #39 follow-ups recover a consumed link when a new document has no saved patch, preserve same-document live edits, clarify saved-versus-original settings and correct the native forward-Tab/focus preparation. The maintainer-supplied `f8619c3` review's independent 44.1 kHz update is distinguished from retained repository 48/96 kHz evidence. [Implementation, compatibility policy, rejection evidence and limitations](settings-validation-c-implementation.md).

Phase 7's scoped implementation awaits independent review. Manual fragment navigation, notice layout optimization and VoiceOver/NVDA qualification remain release tasks. No mobile expansion, DSP/scheduling changes, preset retuning or sonic-fidelity work is included.
