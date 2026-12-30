# PR #44: repeated explicit-action failure feedback

2026-12-30. Maintainer-supplied independent review of `a866ece` identified a
narrow blocker: retained, identical notifications suppressed failures of later
explicit user actions after their floating cards expired. This correction is on
the existing `feat/consolidated-ui` branch and does not merge PR #44.

## Reproduction and correction

The provider intentionally keeps unresolved errors behind the bell and deduplicates
identical passive conditions. External Input, copy-link, preset loading and preset
export published errors without clearing the prior record. Copy-link and preset
loading additionally shared the default `error:Preset Error` ID.

Each caller now uses an operation-specific stable ID and the existing
`removeToast`-before-`showToast` pattern from `useAudioContext`. Copy-link,
preset-load and preset-export success remove only their own obsolete error.
External Input clears its old error when the user explicitly enables it again;
a rejected request publishes a fresh error and switches it off through the existing
callback. There is no permission, microphone-session or audio ownership change,
and no premature success notification or new success callback.

A focused regression also demonstrated that clearing and showing alone does not
renew a still-visible card's countdown when React batches both updates. Records
therefore have a provider-local presentation instance, allocated when a record is
created, and floating cards are keyed by ID plus instance. A clear/replacement
gets a new timer and Radix announcement even within one batch. Identical passive
publications still return the existing record, retaining its instance and
countdown; ordinary signature updates retain their existing behavior. Detail
dialog identity, focus restoration and action invocation are unchanged. No new
store, dependency, persistence, timer policy or notification design is introduced.

## Regression verification

Five new real-provider/component tests exercise all four actual callers (the
microphone hook's outcome is injected at its component callback boundary):

- Failed action → visible, accessibly named card → five-second expiry → retained
  bell entry → identical failed action → visible feedback again.
- Another identical failure four seconds into presentation renews a complete
  five-second budget; the card is visible at 4,999 ms and gone at 5,000 ms.
- A later successful attempt removes the error, including while still visible.
  Unrelated retained recovery survives; routine export success expires entirely.
- Copy-link and preset-load errors coexist despite their common visible title;
  successful copying cannot remove the preset-load error.

The original provider tests still reject passive repeated publications restarting
expiry or reopening expired cards, and cover onboarding/held-note deferral,
modal/action focus and recovery retention. Existing caller and microphone lifecycle
tests remain passing.

[Six assertion-rejected historical/targeted mutations](pr44-notification-action-mutations.json)
cover the full historical implementation, reuse of the cleared card's old key,
and missing success/retry clearing in each of the four callers. These are
behavioral failures (missing visible cards, early expiry or stale error/count),
not compile errors. Mutation files were restored byte-for-byte, and the restored
focused tests pass.

## Preset test reliability

The single 1,225-transition test is now `it.each(presets)` with one ordinary-timed
row for each of the 35 originating presets. Each row retains its fresh-start,
reselection and every one of its 35 target transitions, including the non-default
omitted effects/utility setup and both origin/matching assertions. This preserves
all **1,225 ordered transitions and 35 fresh selections**, with no larger timeout,
removed case or weakened assertion. In the complete concurrent gate the file
required about nine seconds overall while all individual rows passed their normal
budgets.

## Native production verification

[Historical production reproduction](pr44-notification-actions-historical-native.json)
uses the unchanged `a866ece` build and independently confirms both microphone and
clipboard suppression at actual **44.1, 48 and 96 kHz**: initial error, actual
five-visible-second expiry, second failed trusted click, no new floating card.
The report explicitly labels these as reproduced historical defects.

[Six corrected native action cases](pr44-notification-actions-native.json) and
[all twelve existing notification cases](pr44-notifications-native.json) pass on
the candidate at actual 44.1/48/96 kHz. The production script injects permission
rejections and clipboard rejection/success at browser API boundaries, uses trusted
hit-tested pointer events, creates real AudioContexts/worklets and observes live
announcements. Successful microphone recovery connects a silent browser-generated
MediaStream rather than accessing physical hardware. It also checks renewals
before the prior expiry deadline and that only unrelated shared-link recovery
remains after success. It does not use `element.click()` as clickability evidence.

## Complete quality gate

- **1,421 application tests / 83 files**, all passing. The increase from 1,382 is
  five new caller regressions and 34 extra independently reported matrix rows;
  the existing transition coverage is unchanged.
- **179 DSP/runtime checks**, four security checks, ten audio/offline checks and
  three metadata checks pass.
- ESLint, CSS lint, application/configuration/test TypeScript, production build,
  corresponding-source/license distribution checks and pinned byte-identical
  WASM rebuild verification pass. Static DSP baselines are unchanged.

## Changed files and boundaries

| File | Change |
| --- | --- |
| `src/components/ExternalInput/ExternalInput.tsx` | Operation-local microphone error replacement and explicit retry clearing |
| `src/components/CopyUrl/hooks/useCopyUrl.ts` | Operation-local failure replacement and success clearing |
| `src/components/PresetsDropdown/hooks/usePresetsDropdown.ts` | Operation-local failure replacement and success clearing |
| `src/components/SavePreset/SavePreset.tsx` | Operation-local failure replacement and success clearing |
| `src/components/Toast/ToastProvider.tsx` | Fresh presentation instance for newly created records, preserving passive deduplication |
| `src/components/Toast/__tests__/explicitActionNotifications.test.tsx` | Five focused actual-caller/provider regressions |
| `src/utils/__tests__/settingsValidationC.test.ts` | Same transition matrix, independently timed per origin |
| `scripts/notification-actions.check.mjs` | Reproducible historical/candidate native microphone and clipboard checks |
| `docs/release-checklist.md`, `docs/reviews/consolidated-ui-verification.md` | Current gate and review-follow-up references |
| This report and adjacent `pr44-*.json` evidence | Attributed review, reproduced behavior, mutation and native results |

No approved notification visual design, detail-dialog focus restoration, piano
focus behavior, preset semantics, factory definitions, service-worker
implementation or DSP files are changed. Source worktrees and maintainer-owned
formatting/branding/cleanup remain untouched.

## Remaining limitations

Physical microphone permission prompts, listening, physical MIDI, Firefox/Safari
and manual VoiceOver/NVDA verification remain release tasks. The native checks
verify browser live-region publication, not a human screen-reader session.
Preset-load failure is injected at the existing action boundary in component
coverage; development-only SavePreset is exercised through its actual formatter
and clipboard path in those tests, not claimed as a production-toolbar control.
No unrelated review, architecture or cleanup work is included.
