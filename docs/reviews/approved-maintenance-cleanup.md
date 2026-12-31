# Approved maintenance cleanup after PR #44

2026-12-30. Baseline: latest fetched main **`5f4ff53`**, merged PR #44 including
`7928548`. Isolated branch **`chore/approved-maintenance-cleanup`** in
`/tmp/minimoog-maintenance`. Baseline comparison worktree:
`/tmp/minimoog-maintenance-baseline`. Preview: **http://127.0.0.1:5330/**.

The [original bounded audit](final-pre-release-maintenance-audit.md) and the
maintainer's explicit approval are the removal authority. No new broad discovery
or Knip run was performed, no new removal candidates were added, and no further
implementation phase was started. Original audit measurements and linked JSON
are retained with an explicit approval/implementation addendum.

## Reconciliation and exact scope

Path/symbol/import searches were repeated against merged PR #44, including current
notification and onboarding imports, domain barrels, tests, scripts, documented
examples and resource URLs. The [machine-readable removal list](approved-maintenance-removals.json)
contains every removed file, original byte size/hash, and each exact CSS selector
or keyframe removed. The scope is **24 files**, **32 CSS rules/keyframes** and only
the previously approved helper/export removals below.

| Approved group | Removed scope |
| --- | --- |
| Countdown | CountdownToast TSX, index and CSS; `useCountdownToast.ts` and its Minimoog barrel entry |
| Unused components/hooks | `LazyImage.tsx`; LfoWaveformSwitch TSX/index; dormant `useLfo.ts`; `useMemoizedSelector.ts` and its hook barrel entry |
| Unused utility modules | `Minimoog/utils/synthUtils.ts`; duplicate `audioWorkletPerformanceHandler.ts`; `signalUtils.ts`; permissive `stateConversionUtils.ts`; corresponding domain barrel entries |
| Empty/unused indirection | Knob `attackDecayMapping.ts` relocation stub; OscillatorBank components/hooks/icons indexes; PowerButton index; PresetsDropdown hooks index |
| Unimported styles/assets | CopyUrl and PowerButton CSS modules; `back-panel-with-screws.png`, source duplicate `minimoog-logo.webp`, and `vertical-gloss-black.svg` |
| Keyboard callbacks | Only `handleMouseLeave`, `handleKeyInteraction`, `handleKeyLeave`, their returned properties and matching return-type entries; retain all real handlers, cleanup and ownership ledger |
| Helper API | `getTooltipTitle`, `hasTooltipData`, `getKnobSensitivity` plus barrel entry, `getPresetsByCategory`, `BROWSER_SHORTCUT_KEYS`, `SAFE_SYNTH_KEYS`, and unused `OctaveRange`/`createOctaveRange` pair |
| CSS subsets | Button `.minWidth`; Dropdown `.selected`; Keyboard `.octaveIndicator`/exclusive `fade-in`; listed Minimoog mobile variants; listed Onboarding exit/transition/old navigation variants and exclusive keyframes; OscillatorModulation `.oscillatorPanel`; Panels `.control` descendants; SidePanel `.mobileSidePanel`; Tooltip `.title`; global `.loading` |

**An approved candidate is now live and retained:** Button `.secondary`, including
its nested `.label`, is used by PR #44's OnboardingNavigation for Prev, Next and
Get Started. The original audit predates this consumer. Only `.minWidth` is removed
from that module. Removing `.secondary` would change current onboarding geometry;
keeping it is required by the preservation boundary.

The Ribbon component/styles were already removed in merged PR #44; this cleanup
neither restores nor removes them again. The retained third-party ribbon credit
in `THIRD_PARTY_NOTICES.md` remains byte-identical.

Removed files total **111,072 source-repository bytes**, including **88,757 bytes**
of unreferenced source images. Those source images were not emitted by the baseline
build, so their removal is not a transfer-size saving. Retained review evidence
adds documentation; the source-file total is not a claim about net Git history
size or a runtime performance improvement.

## Dependency change

A final import search confirmed that CountdownToast was the only
`@radix-ui/react-progress` consumer. Component/hook/styles and dependency were
removed atomically. Package and lockfile lose only that direct dependency and its
`@radix-ui/react-progress@1.1.7` package entry. Every other lockfile package entry,
version and integrity is identical, with no development dependency removed or
upgraded. Fresh isolated `npm ci --ignore-scripts` installs succeed; the candidate
was also installed offline from the populated temporary cache with the inherited
TLS-disable environment variable explicitly unset. The shared workspace's
`node_modules` was never changed.

## Intentionally retained

- Public `cursor.svg`, the legacy fixture's `arrow.svg`, the **used public**
  `/images/minimoog-logo.webp`, and all other public assets.
- Ambiguous export modifiers/selectors, unused-selector flags requiring separate
  verification, LED variants, and dynamic/helper-selected styles.
- All active pooling, optimization and metrics infrastructure, including the
  initialized `audioWorkletPerformance.ts`; only the explicitly listed dormant
  duplicate bridge is removed.
- Required worklets, C/WASM, checksums, corresponding source, LGPL/MIT license texts,
  attribution, pinned build tooling, manifests and service-worker implementation.
- Existing verification scripts, historical processors/worker fixtures, reference
  probes and test infrastructure. `attackDecayMapping.test.ts` remains and imports
  the current shared mapping helper; its matching filename did not make it dead.
- `updateURLWithState` and other helpers outside the exact approved inventory.
  Documentation identifies its unused compatibility role without deleting it.

[Preservation checks](approved-maintenance-preservation.json) confirm 18 named
runtime/license paths, **153 existing test/harness/fixture files**, and every
factory preset definition are unchanged. The build comparison additionally
verifies all **27 public files** byte-for-byte. Audio/input ownership, preset-origin
semantics, notification lifecycle and piano pointer-focus behavior remain intact.

## Previously identified documentation corrections

- AudioWorklet guide: actual white/pink noise filenames, versioned asset helpers,
  retained filter registration identifier and singleton readiness ownership;
  replace the obsolete optimized/basic rollout instructions. Earlier descriptive
  percentage claims are explicitly not new benchmarks or performance guarantees.
- Performance guide: remove the claim that unused selector wrappers/LazyImage were
  adopted; use live selectors, actual pool argument order and the initialized
  metrics singleton's exported accessor instead of constructing an unexported
  class or taking over message handling.
- Configuration guide: Phase 7's authoritative descriptors, canonical versus
  startup/URL defaults, serialized waveform/range/volume domains and fallback
  semantics. No production domains or mappings are changed to match prose.
- Storage guide: remove obsolete countdown/ten-second clearing examples; describe
  actual namespaced keys, durable versioned links, consumed-entry markers,
  recovery, consent-off behavior and retained origin metadata.
- Historical PR #28/#29 reports: add supersession context for the merged PR #36
  filename/rate correction while leaving historical claims and measured results.
- Release checklist: mark merged PR #44 status, link this approved implementation,
  clarify the historical Phase 3 configuration-checking status and superseding
  shared-timestamp evidence. No scheduling correction or release qualification is
  claimed.

## Complete gate

**1,421 application tests / 83 files**, all passing; **179 DSP/runtime checks**,
four security checks, ten audio/offline checks and three metadata checks pass.
ESLint, CSS lint, application/configuration/test TypeScript, production build,
source/license distribution validation and pinned byte-identical WASM rebuild
verification pass. No test was deleted, numerical threshold changed, static audio
baseline regenerated or executable DSP code changed.

## Production build comparison

Both builds use isolated clean installs from their respective lockfiles; comparing
against the shared editor installation was discarded as an unequal dependency
setup. [Retained measurements](approved-maintenance-build-comparison.json):

| Output | Main baseline | Cleanup | Change |
| --- | ---: | ---: | ---: |
| JavaScript, 16 files | 624,166 B | 623,849 B | −317 B |
| JavaScript, sum of per-file gzip | 188,301 B | 188,236 B | −65 B |
| CSS, two files | 63,245 B | 59,878 B | −3,367 B |
| CSS, sum of per-file gzip | 14,246 B | 13,556 B | −690 B |

Gzip uses level 9 per file; these are generated-byte measurements, not measured
latency, CPU, memory or deployed compression claims. UI hashes/release-manifest
identity change as expected. Public/audio bytes and content-versioned audio URLs
remain unchanged. Vite generates the new precache and integrity manifest; there
is no manual worklet/checksum migration or renamed asset.

## Native, visual and offline verification

- [13 keyboard/onboarding interaction cases](approved-maintenance-interaction-native.json)
  at actual **44.1/48/96 kHz**: wheel capture/centering, Enter/Space keys,
  pointer-slide release, power-off release, touch-cancel MIDI handback, dialog
  focus, Retry and recovery access, unsupported-layout gating.
- [12 notification cases](approved-maintenance-notifications-native.json), including
  all three rates, seven viewport sizes, held-note behavior, retained recovery,
  dialog focus, quiet normal operation and overflow geometry.
- [Three complete preset-rate matrices](approved-maintenance-presets-native.json):
  all 35 factories at each actual rate, retained origin/edit/reload/revert,
  green/yellow badges, fixed trigger width, category filtering and repair/URL
  boundaries.
- [Exact before/after computed-style and geometry equality](approved-maintenance-visual.json)
  at 1440×1000 / actual 48 kHz for settled onboarding/primary action, white/black
  piano keys, back/mid panels, preset trigger/list/Active badge and delay
  panel/Close. Trusted pointer/keyboard actions verify primary focus, Tab focus,
  pointer outline clearing, preset selection display and panel open/close.
  Final baseline/candidate screenshots were inspected locally; no pixel-identical
  screenshot or full human visual-release approval is claimed. The focused
  [reproduction probe](approved-maintenance-visual.check.mjs) saves screenshots.
- [Current and legacy upgrades](approved-maintenance-offline-upgrade.json) plus
  [current and legacy delay upgrades](approved-maintenance-offline-delay-upgrade.json)
  pass at actual **48 kHz**. They require failed-install rollback, unchanged
  active release, notification dismissal/reopening before explicit update,
  both old windows loading the new document, offline cached CSP, actual optimized
  registration/WASM readiness and measurable high-versus-low filtered audio.
  The delay variant also checks the current versioned delay bytes and finite
  audible output after the full two-second tap. These are real service workers,
  not merely manifest inspection or pass-through audio.

### Harness observations, not hidden passes

The unchanged Phase 9A driver initially failed a wheel-capture assertion on the
candidate; unchanged baseline passed. A dialog-absence-only guard still allowed
an immediate wheel-value assertion to fail. A temporary driver now positively
observes the required focus restoration and physical wheel hit target before the
same assertions: all 13 cases pass, with no production wheel/dialog change.
Do not treat the original failed run as a pass or claim every historical harness
failure has been explained. [Initial and intermediate observations](approved-maintenance-native-limitations.json)
are retained separately from the final result.

The original offline harness programmatically clicks Power, which timed out under
this fresh browser's normal autoplay policy. A temporary driver supplies trusted
Power and piano gestures; browser autoplay policy is unchanged. Its original
readiness/audio/upgrade assertions are retained. The optional delay variant passed
one reused-origin case but then hit a DOM timeout while resetting the second old
fixture; both cases pass on fresh isolated fixture origins. Those initial failures
remain recorded, not relabeled as successful runs. Existing harness sources are
unchanged; the exact temporary-driver changes are retained in
[this patch](approved-maintenance-native-driver-adjustments.diff).

The new visual probe also awaits asynchronous readiness predicates rather than
coercing a Promise to true, and requires full animation/geometry settling before
exact comparison. This is validation infrastructure, not an application timing
change. No arbitrary production delay, tolerance relaxation or global harness
redesign is introduced.

## Working tree and process integrity

A hash snapshot protects **39 local files** in the primary workspace, including
the 27 maintainer formatting files, branding asset and pre-existing documentation.
They are neither overwritten, staged nor included as local diffs. The audit and
linked historical reports are copied into this isolated branch for a reviewable
scope record; the originals remain untouched. Other feature worktrees are intact.

[Process recheck](approved-maintenance-process-recheck.json) records the original
PID inspection and completed task-owned server/profile shutdown. Only task-created
fixture servers and dedicated test-browser profiles are eligible for shutdown. Ordinary Chrome, existing development/preview
servers and uncertain older test sessions are preserved. The candidate preview
on 5330 is intentionally left available for maintainer review.

## Remaining release work

Independent review/merge of this cleanup remains open. Physical microphone/MIDI,
Firefox/Safari, manual VoiceOver/NVDA, tablet/touch qualification, factory/custom LO
listening, hardware calibration and final release-candidate installation/offline
checks remain outstanding. Existing shared-timestamp scheduling, filter/native
measurement, recorder/startup-readiness and sonic-fidelity follow-ups stay deferred.
No new feature, architecture, dependency upgrade or implementation phase is added.

## Reproducing the native driver checks

Build the baseline and candidate from clean lockfile installs and serve them on
5331 and 5330 respectively. Use dedicated Chromium debugging profiles; hardware
output is muted by the probes. Run the unchanged notification/preset scripts with
`VOICE_APP_URL=http://127.0.0.1:5330` and the profile's `VOICE_BROWSER_URL`.

For interaction/offline checks, copy `scripts/phase9a-interaction.check.mjs` and
`scripts/filter-upgrade-browser.check.mjs` into a temporary directory and apply
`approved-maintenance-native-driver-adjustments.diff` there (`patch -p1`). Execute
those scratch copies from the repository root. The patch supplies positive focus
readiness/hit checks and trusted audio gestures; it does not alter expected output.
Start `SECURITY_CHECK=1 python3 scripts/filter-upgrade-server.py <baseline-worktree> 5332`,
then run the scratch upgrade driver with `SECURITY_CHECK=1 UPGRADE_PORTS=5332,5333`.
Use a separate fresh fixture pair, as done here at 5334/5335, for its `--delay`
variant. The standalone visual probe accepts `BASELINE_URL`, `CANDIDATE_URL` and
`VOICE_BROWSER_URL` and writes its report to the first positional argument.
