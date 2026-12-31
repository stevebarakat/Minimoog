# Final pre-release maintenance audit

Audit date: 2026-12-28. Baseline: latest `origin/main`, `8812e6c09193269697a55d4396ead4cff7350dd4`, merged PR #43. **All nine implementation phases are complete; release qualification remains outstanding.** This is an inventory for maintainer approval, not an approved removal plan or release sign-off.


**Approved implementation follow-up (2026-12-30):** The inventory and measurements
below are the original read-only audit. The maintainer subsequently approved only
the exact confirmed-removal candidates and CSS subsets, plus atomic CountdownToast
/ `@radix-ui/react-progress` removal and the listed stale documentation corrections.
Ambiguous exports/selectors, cursor, LED variants, optimization infrastructure and
required distribution/test assets remain excluded. Reconciled against merged
PR #44 at `5f4ff53`; see [implementation and verification](approved-maintenance-cleanup.md).
Original approval-boundary language below is retained as historical context.

## Working-tree integrity

The shared workspace was on `feat/phase-9b-policy-metadata` at `5f1dbab`, with exactly **27 modified files, all under `src/utils`** (816 insertions / 385 deletions). The committed tree at that HEAD equals the merged-main tree. The maintainer subsequently confirmed using editor auto-format only.

An isolated detached worktree at `/tmp/minimoog-final-audit` was created from latest main. Analysis uses committed files there, not the local formatted versions. No local changes were discarded, staged, committed or overwritten. Documentation from this audit is saved in the shared workspace for review; no commit or PR was created.

TypeScript parsed all 27 before/after pairs without diagnostics. Recursive syntax comparison normalizes only formatting parentheses and identifier/string property-name spelling, while retaining literal values, operators, modifiers and child order. All pairs match. Comment-token text also matches after whitespace normalization. Changes consist of line wrapping, indentation, trailing commas, optional parentheses and quoted/unquoted property names. This is stronger evidence than `git diff -w`, which still reports trailing commas and quotation changes. [Per-file results and hashes](final-maintenance-integrity.json) allow checking that the files remain untouched; no claim about authorship was inferred from their timestamps.

## Phase 9B closure and production headers

The independent approval of **`5f1dbab`** is **maintainer-supplied evidence**. Raw reviewer artifacts were not supplied with this request. Merged PR #43 closes Phase 9B and therefore the implementation portion of Phase 9. The release checklist and Phase 9B report are reconciled accordingly.

Unauthenticated HTTPS GETs to **https://www.minimoog.app/**, `/sw.js` and `/manifest.json` returned **HTTP 200** on 2026-12-28. All three carry the exact CSP committed in `vercel.json`, including `frame-ancestors 'none'`, `worker-src 'self'` and `script-src 'self' 'wasm-unsafe-eval'` without JavaScript `unsafe-eval` or script `unsafe-inline`. `X-Frame-Options: DENY` and the existing Permissions Policy are present. HTML has no CSP meta and has the correct canonical URL. The live manifest matches committed JSON; the live worker contains its generated release manifest. [Sanitized live evidence](final-maintenance-production-headers.json).

These are new **production HTTP observations**, not a new remote audio, install or cross-browser qualification. The full gate/native/offline results retained in [PR #43's report](phase-9b-policy-metadata.md) remain historical evidence: 1,344 application tests / 80 files, 179 DSP/runtime checks, ten audio/offline checks, four security-policy checks and three generated-metadata checks. The four security-policy checks were rerun during this audit and pass. No complete quality gate was rerun for this documentation-only inventory. Existing cached documents retain their old policy until the established update flow replaces them; inspecting an uncached network response does not prove every returning user's upgrade.

Retained non-blocking independent-review topics and concrete qualification boundaries:

| Topic | Retained task / limitation |
| --- | --- |
| Noscript readability | PR #43 proves visible fallback, not comfortable font size, spacing, contrast or real assistive-technology reading. Qualify the deployed paragraph visually; no styling changed here. |
| Local HTTP preview | Production preview deliberately uses the full HTTPS-oriented policy, including `upgrade-insecure-requests`. Local HTTP behavior varies by browser/loopback treatment; use HTTPS for faithful qualification. Development's explicit HMR/HTTP policy is separate. Do not loosen production for Vite. |
| Browser minimum versions | The report documents Wasm-CSP support from Chromium/Edge 97, Firefox 102 and Safari/iOS 16. These are feature-support floors, not a verified minimum for the complete instrument. Consolidated user-facing browser requirements and actual Firefox/Safari release runs remain open. |
| Security-policy test gaps | The current tests cover selected policy invariants, adapter equality and native probes, not exhaustive allowlists or arbitrary duplicate directives. The audit independently observes that the directive `Map` would overwrite duplicate names and that `object-src`, `base-uri` and `form-action` have no independent expected-value assertions. Record targeted future rejection cases; no security tests/policy are changed here. |

## Method and bounded coverage

Knip **6.59.0** was run from an isolated temporary npm cache, with no repository dependency/lockfile changes. The first acquisition inherited an existing environment TLS-disable warning; it was not configured by this audit. Subsequent commands explicitly removed that variable and the contextual run used the populated cache offline. No permanent package was installed.

Three passes were compared: default (48 file, 116 export, 48 type and three duplicate-export flags), production (79 file flags and one dependency flag), and a contextual pass explicitly treating scripts, review probes, public worker entry points and Vite/security/PostCSS/ESLint configurations as entries (114 export, 48 type, three duplicate-export flags and external `emcc`). The raw-source glob in `audioAssets.test.ts` makes every production TS/TSX file reachable as **text** in test-inclusive analysis; this is not proof its functions execute. Conversely, a production-only run incorrectly treats test infrastructure and Node build adapters as unused. Neither result is authoritative.

Reference checks cover tracked source, tests, scripts, docs, HTML, manifests, hosting/configuration and CI. Static and literal dynamic imports, lazy Delay/Reverb chunks, aliases, barrel exports, same-file calls, CSS module bracket/template/helper lookups, global CSS, worklet URL/registration pairs, WASM fetching, service-worker generated precaches and LGPL distribution requirements were traced. CSS scanning used TypeScript/PostCSS already installed in the project; dynamic lookups were manually checked. No modules were invoked to infer usage and no synthesizer settings/audio behavior changed.

[Compact analyzer flags and dispositions](final-maintenance-static-inventory.json) retain the remaining export/type observations. A flag that an **export** is unused does not mean its function is unused inside its own module. This distinction rules out several tempting but incorrect deletions below. The inventory is bounded, not a proof that every dormant branch or CSS custom property is dead. No bundle-size/performance benefit is claimed without a cleanup build measurement.

## Confirmed unused — safe removal supported by repository evidence

Each row is a separate approval candidate. “Safe” means no supported repository consumer was found, including dynamic/test/build paths; it does not authorize deletion now. Remove dependent barrel lines atomically if a later cleanup is approved. All source modules are private application internals (`package.json` is private, with no published package exports); documentation-only examples are called out rather than mistaken for executable callers.

| Path / exact scope | Evidence | Removal risk | Expected benefit |
| --- | --- | --- | --- |
| `src/components/Keyboard/hooks/useKeyboardHandlers.ts`: `handleMouseLeave`, `handleKeyInteraction`, `handleKeyLeave` | Only declarations/returned properties and the unused return-type declaration name them. `Keyboard.tsx` destructures four different handlers; tests use press/release/cleanup only. `usePianoKeyInteraction.ts` owns pointer IDs and capture. | Low with focused keyboard regressions; retain the hook, cleanup effect, real handlers and audio ledger. | Remove obsolete mouse-slide callbacks and their misleading contract. |
| `src/components/CountdownToast/CountdownToast.tsx`, `index.ts`, `CountdownToast.module.css`; `src/components/Minimoog/hooks/useCountdownToast.ts` and its barrel line | No render/hook caller in app, tests or scripts. Only the local export and Minimoog hook barrel connect them. | Low as one unit; do not remove the active ordinary Toast provider. | Delete unused countdown component/state/styles. |
| `src/components/LazyImage/LazyImage.tsx` | Only definition; no JSX/import/dynamic caller. Performance guide advertises it, but app images use ordinary `img`. | Low; correct that guide alongside future removal. | Reduce unused observer/component surface. |
| `src/components/LfoWaveformSwitch/LfoWaveformSwitch.tsx` and `index.ts` | Only definition and local re-export. Existing live controls do not import this component. | Low; preserve live LFO controls and mappings. | Remove dormant alternate switch. |
| `src/components/Minimoog/hooks/useLfo.ts` | Only definition; no hook caller. Actual modulation uses the existing synthetic source/manager. | Low; **do not wire it in** (that would create an extra audio oscillator). | Remove obsolete, inactive node-creation path. |
| `src/components/Minimoog/utils/synthUtils.ts` (`mapOscillatorType`) | Definition only; oscillator factory/registry has its own active dispatch. | Low; preserve active waveform registry. | Remove unused alternate waveform mapper. |
| `src/hooks/useMemoizedSelector.ts` and its line in `src/hooks/index.ts` | The four exported hooks call only each other; no application/test consumer. Guide examples mention them but do not execute. | Low if stale examples are retired together; leave actual selectors/store unchanged. | Remove unused wrappers and inaccurate optimization claims. |
| `src/utils/audioWorkletPerformanceHandler.ts` and its `utils/audio` barrel line | No consumer of its five exports beyond its own methods/barrel. `useAudioContext.ts` initializes the different implementation in **`audioWorkletPerformance.ts`**. | Low after checking same-name imports; retain the initialized implementation. | Remove duplicate dormant metrics bridge without redesigning metrics. |
| `src/utils/signalUtils.ts` and its barrel line | `linearToLogGain` has no caller. `useAuxOutput.ts` uses a separate local function with that name. | Low; leave the active local gain function unchanged. | Remove unused helper. |
| `src/utils/stateConversionUtils.ts` and its barrel line | `parseAndClamp`/`parseOrDefault` have no current caller; PR 7B uses `parseCompleteNumber`. PR 7A references are historical evidence. | Low; preserve historical reports, active URL contract and numeric parser. | Remove obsolete permissive parsers. |
| `src/components/Knob/utils/attackDecayMapping.ts` | Comment-only relocation stub; no active import. Mapping tests import the current shared utility. | Low. | Remove empty obsolete file. |
| `src/components/OscillatorBank/components/index.ts`, `src/components/OscillatorBank/hooks/index.ts` | Empty and comment-only respectively; no imports needing their path. | Low; keep real component/hook modules. | Remove empty barrels. |
| `src/components/PowerButton/index.ts`, `src/components/PresetsDropdown/hooks/index.ts`, `src/components/OscillatorBank/icons/index.ts` | Only re-export declarations; consumers import actual module paths, not these barrels. | Low; keep exported implementations. | Remove unused indirection. |
| `src/utils/tooltipUtils.ts`: `getTooltipTitle`, `hasTooltipData` | No callers; active Tooltip uses `getTooltipContent`. | Low; retain content helper. | Reduce dead helper API. |
| `src/components/Knob/utils/knobCalculations.ts`: `getKnobSensitivity` and its barrel entry | Only definition/re-export; current interaction sensitivity is computed elsewhere. | Low; preserve used calculations. | Remove unused sensitivity calculation. |
| `src/data/presets.ts`: `getPresetsByCategory` | No caller; active dropdown filters its own list. | Low; preserve every preset definition and order. | Remove unused helper only. |
| `src/utils/keyboardUtils.ts`: `BROWSER_SHORTCUT_KEYS`, `SAFE_SYNTH_KEYS` | Definition-only constants; current keyboard admission uses other functions/constants. | Low; keep actual shortcut/focus guards. | Reduce obsolete lists. |
| `src/types/branded.ts`: `createOctaveRange`, associated `OctaveRange` | Constructor never called; type only supports that constructor. | Low; keep every used branded constructor/domain. | Remove unused type/constructor pair. |
| `src/components/CopyUrl/CopyUrl.module.css`, `src/components/PowerButton/PowerButton.module.css` | No import, CSS import or dynamic lookup; current components compose shared Button/RockerSwitch/LED styles. | Low. | Remove unshipped obsolete styles. |
| `src/components/Panels/images/back-panel-with-screws.png` | No path/basename reference; active Panels CSS uses `back-panel.png` and `mid-panel.png`. | Low. | Remove 84,765 repository bytes; no claimed transfer saving for an unimported source asset. |
| `src/components/Panels/images/minimoog-logo.webp` | Unreferenced source duplicate; byte-identical to the **used public** `/images/minimoog-logo.webp` (SHA-256 prefix `e7d788bb1c8f11f6`). | Low; retain public image. | Remove 3,788 duplicate repository bytes. |
| `src/components/RockerSwitch/images/vertical-gloss-black.svg` | No URL/reference; current switch CSS selects `gloss.svg`, `horizontal-gloss.svg` and `vertical-gloss.svg`. | Low. | Remove 204 unused repository bytes. |

Confirmed unused style subsets, supported by importer inspection and no dynamic/class-name consumer for these exact names:

| CSS path / selectors | Evidence | Removal risk | Expected benefit |
| --- | --- | --- | --- |
| `src/components/Button/Button.module.css`: `.secondary`, `.minWidth` | No lookup; min width is applied inline, no secondary variant prop. | Low; visual smoke on shared buttons. | Remove obsolete variants. |
| `src/components/Dropdown/Dropdown.module.css`: `.selected` | No module lookup or consumer; aria selection uses current item markup. | Low; verify selected appearance. | Remove unused selection style. |
| `src/components/Keyboard/Keyboard.module.css`: `.octaveIndicator` and its exclusive `fade-in` keyframes | No octave-indicator markup; keyframes used only by that rule. | Low. | Remove obsolete indicator CSS. |
| `src/components/Minimoog/Minimoog.module.css`: `.mobile`, `.mobileControls`, `.mobileWelcome` rules | No module access/markup; unsupported-layout message is a separate component. | Low; preserve current unsupported-layout CSS and gating. | Remove unused mobile-instrument styling. |
| `src/components/Onboarding/Onboarding.module.css`: `.exiting`, `.transitioning`, `.arrow`, `.button`, `.primary`, `.skip`, `.centeredTooltip`; `fade-out`, `slide-out` keyframes | No lookup in three importers; navigation composes shared Button; exit timer/transition path removed. `fade-in` and highlight animation are live. | Low with onboarding smoke; retain modal/highlight/focus styles. | Remove obsolete custom navigation/exit styles. |
| `src/components/OscillatorBank/components/OscillatorModulation.module.css`: `.oscillatorPanel` | Only `.container` is used. | Low. | Remove dormant red-background debug rule. |
| `src/components/Panels/Panels.module.css`: `.control` and descendant rules | No `.control` markup/lookup in importers; real panel classes are used. | Low. | Remove obsolete demo-control styling. |
| `src/components/SidePanel/SidePanel.module.css`: `.mobileSidePanel` | No consumer; current side panel uses `.sidePanel`/`.switches`. | Low. | Remove unused variant. |
| `src/components/Tooltip/Tooltip.module.css`: `.title` | No lookup; live headings use nested `h3` rule. | Low. | Remove unused title class. |
| `src/styles/global.css`: `.loading` | No literal class consumer; Suspense fallback uses `.loader`. | Low; retain `.loader`/animation and accessibility helpers. | Remove redundant loading layout. |

These are candidates only. Even low-risk CSS cleanup should run the existing gate and focused visual checks in its later approved PR. Third-party copyright/license comments, including the Ribbon attribution, must survive any style cleanup.

## Probably unused — requires further verification

| Candidate | Evidence and unresolved question |
| --- | --- |
| `public/images/cursor.svg` (1,466 bytes) | No literal/basename consumer, generated URL construction or documented external reference found. It is nevertheless publicly addressable and included in every generated precache. Confirm external consumers and exercise offline upgrade/install before removal; lack of repository references is not proof of no public consumer. |
| `@radix-ui/react-progress` in `package.json` | Production Knip reports it; its only source consumer is the unused CountdownToast. Remove dependency/lockfile entries only atomically with that component after approval, then verify tree/build. It cannot be removed independently while that import remains in typechecked source. No other runtime or development dependency was independently confirmed unused. |
| Redundant export modifiers/barrel entries in the compact analyzer inventory | Many flags represent **no external import** of a symbol used locally. Optional export-only removal needs a narrow follow-up; never delete the implementations from that flag alone. |
| `src/store/selectors.ts`: unused external selector exports, especially `useOutputState`, `useUserSettings`, `useWelcomeTour`, `useReverbState`, `useAudioContext`, `useAudioContextError` | These lack external consumers, while many flagged primitives are called by live grouped selectors. Assess exact symbol-level removal, not deletion of the module or its primitive functions as a group. |
| `src/components/Ribbon/Ribbon.module.css`: `.leftTop`, `.leftBottom`, `.rightBottom` | Current component hardcodes right-top positioning. These come from attributed third-party CSS; verify desired retained variants and preserve its license before trimming. No change here. |
| `src/components/VintageLED/VintageLED.module.css`: `.vintageLedWhite`; `src/components/OverloadIndicator/OverloadIndicator.module.css`: red-specific rules | Current props/helper calls select other colors, but templated/helper lookup and styling variants need focused verification. Do not confuse them with the many **used** helper-selected LED classes. |
| Broad optimizer/pooling APIs and unused type aliases | Tests, initialization, dynamic memory cleanup, docs and existing post-release maintenance commitments overlap. No subsystem removal or redesign approved. A future export-level pass can use retained flags; do not delete working optimization/pool infrastructure wholesale. |

## Intentionally retained

| Path / family | Why it remains |
| --- | --- |
| All six `public/audio/**/*.js` processors | Delay, modulation monitor, overload meter, filter, pink and white noise are loaded through `AUDIO_ASSET_PATHS`/`audioAssetUrl`; `addModule` and `registerProcessor` names form the runtime edge that ordinary TS import graphs miss. |
| Huovilainen C/WASM, `COPYING.LESSER`, `LICENSE.MIT`, `UNLICENSE`, notices, `README.md`, `build.sh`, `SHA256SUMS`; root notices/build wrapper | Required corresponding source, attribution/license/build distribution; checked by `scripts/check-filter-distribution.mjs`, reproducible build and offline inventory. “Not imported as TS” is irrelevant. No licensing asset is an unused-removal candidate. |
| `public/sw.js`, `manifest.json`, `robots.txt`, versioned asset plugin, Vite/security adapters, `.htaccess`, CI and tsconfigs | Browser/build/hosting entry points, public metadata or alternative-host configuration. Vite imports its plugins; contextual analysis removes their spurious file flags. Apache is an explicitly supported adapter, not a redundant second active Vercel policy. |
| `public/images/arrow.svg` | Legacy service-worker fixture precache/badge explicitly references it. Removing it can break legacy installation/upgrade reproduction; retain until a separate compatibility decision. |
| Other public images | Icon/social screenshot/manifest, MobileMessage small screenshot, runtime Logo and README's original-instrument image are real consumers. README-only does not mean unused. |
| All five Futura fonts, hinge/knob/switch/panel/side assets with CSS URLs | Loaded from CSS; inspect URL edges, not TS imports alone. No whole font family/weight removal inferred from missing component imports. |
| `src/components/Effect/Effect.tsx` lazy Delay/Reverb imports | Literal dynamic imports used by real effects panels. |
| `src/styles/dropdown-shared.css` | Side-effect imports in Effects/Options/Presets dropdowns and CSS `@import`; real global class strings. CSS-module-only scanning initially misses alias side-effect imports, corrected during audit. |
| Knob/RockerSwitch/Screw/Toast/Countdown variant classes; LED `cssModule(...)` classes; react-rnd global handles | Dynamic bracket/template/helper lookups or third-party generated DOM. Preserve live variants; Countdown styles are removable only as part of its whole unused component. |
| `toLogarithmic`, `fromLogarithmic`, `useMediaQuery`, `useIsTablet`, `useIsDesktop`, `mapCutoff`, numeric knob mappings, `requestMicrophone`, `isTouchDevice`, `noteToMidiNote`, `monitorMemoryUsage`, `registerOscillator` | Flagged **exports**, but called internally by real functions (some also by tests). Keep implementations. `EFFECT_IDS`, `URL_FIELDS`, `IDENTITY_EXCLUDED` and optimization defaults are also used locally. |
| `src/test/**`, native checks/mutations in `scripts/**`, historical basic processor `.txt`, legacy worker fixture, review probes/reference models in `docs/reviews/*.mjs` | Test roots and manually invoked reproduction evidence, not production imports. CI/package scripts or documented manual commands are consumers. Preserve recorded historical bytes and source-derived reference probes. Knip's `emcc` warning denotes the documented pinned external compiler/toolchain, not a missing npm dependency. |
| Existing dev dependencies | Type declarations, peer tooling (`@testing-library/dom`, PostCSS), Vitest UI/coverage scripts, linters/configs, Vite minification and build plugins have tooling roles. No dev dependency meets the confirmed-unused standard in this bounded audit. |

## Stale documentation and examples

Inventory these for a later documentation-only correction; do not delete historical implementation/review evidence.

| Path | Concrete stale statement / proposed bounded action |
| --- | --- |
| `docs/audio-worklet-integration-guide.md` | Noise examples name nonexistent `white-noise-processor-optimized.js` / `pink-noise-processor-optimized.js`; stale optimized rollout checklist. Update to actual versioned helpers/names. Preserve correct registered filter identifier with `-optimized`. |
| `docs/performance-optimization-guide.md` | Advertises unused memoized selector/LazyImage paths as adopted; example instantiates an unexported class from the wrong metrics module. Reconcile examples with actual callers; no performance rewrite. |
| `docs/config-readme.md` | “No parameter validation” predates Phase 7; waveform/default/range examples are stale (including square in factory waveform domains). Link authoritative settings contract and distinguish canonical/startup defaults; do not change actual mappings to fit prose. |
| `docs/development-storage.md` | Documents `updateURLWithState`, currently unused. Reconcile documented helpers with actual Copy URL/history-entry lifecycle before deciding whether that helper should remain. |
| `docs/audio-processors-readme.md` | “Including optimized versions” implies nonexistent alternative processor distributions. Clarify one supported module per role. |
| `docs/reviews/pr28-pr29-test-follow-up.md`, `docs/reviews/pr29-filter-cutoff-proposal.md` | Top historical-distribution notes still say **current main** ships the old `-optimized.js` filename and rename awaits approval. Add accurate supersession context without rewriting original measurements. |
| `docs/release-checklist.md` / historical Phase 3 paragraph | Historical verification described config checking as open; now completed by PR #43. Header/status/Phase 1/9B are reconciled here; preserve historical test counts as historical. |
| `docs/release-checklist.md` / Phase 5 handback item and older review snapshots | An earlier bounded run says no pitch defect was reproduced; later confirmed shared-timestamp onset offsets remain a real non-blocking deferred defect. Cross-link the superseding evidence rather than deleting historical uncertainty or claiming scheduling fixed. |

No obsolete executable configuration or standalone verification script was confirmed safe to remove. Many are rarely run, but preserve reproducibility, native checks or supported hosting. Documentation corrections above do not authorize changes to algorithm, pool, scheduler, settings or ownership architecture.

## Remaining processes

[Process/listener snapshot](final-maintenance-processes.json) identifies **16 roots** (including one parent Vite wrapper without its own listener). **None was terminated.** Ordinary user Chrome was excluded; only isolated testing profiles are named below. Process age/profile/command establishes probable session provenance, not certainty that no one is currently using an endpoint.

| PID(s) | Role / listener(s) | Provenance |
| --- | --- | --- |
| 37632 / 38809 | Vite preview 5224 / development 5225 | Completed Phase 9B production/dev verification. |
| 38359 / 38707 / 39047 | Upgrade fixture pairs 5240–5241 / 5250–5251 / 5260–5261 | `/tmp/minimoog-9b-baseline` fixtures from completed Phase 9B checks. |
| 84169 | Isolated headless Chromium, CDP 9271, `/tmp/minimoog-settings-b` | Reused settings/Phase 9 checks. |
| 6492 / 91462 / 96243 | Isolated headless Chromium CDP 9244 / 9241 / 9242 | Review-follow-up, footage and immediate-filter profiles respectively. |
| 47287–47288 / 84314 / 92737 / 96208 | Preview 5194 / 5214 / historical 5215 / 5192 | Earlier native/historical verification sessions. |
| 91456 / 88182 | Vite 5191 / 5173 | Long-running development servers; current interactive use cannot be established, so leave alone. |

## Approval boundary and remaining release work

Approve a selected set of confirmed candidates before any removal. Dependency and public-asset decisions require their additional checks; no cleanup PR, new permanent dependency, process termination or production code change has occurred. The original 27 formatting changes remain independently owned by the maintainer.

Physical microphone/MIDI consent/hardware, Firefox/Safari, manual VoiceOver/NVDA, tablet/touch qualification, factory/custom LO listening, installation/offline final-candidate checks and all deferred DSP/timing/harness/sonic tasks remain open. Completion of implementation phases and this read-only inventory does not complete those tasks.
