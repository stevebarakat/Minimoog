# Consolidated UI review

2026-12-30. Branch `feat/consolidated-ui`, based on latest fetched main
`8812e6c` (merged PR #43). Production preview: **http://127.0.0.1:5314/**.
This is a combined review of already approved UI work, not another implementation
phase. It supersedes the separate-preview instructions in the source reports.

## Included

- Complete [floating notifications](notification-ux-implementation.md), including
  compact cards, explicit Radix detail dialogs, retained recovery/update actions,
  five visible-second timers, onboarding/held-note deferral, quiet routine offline
  success, icon-only bell and the single footer GitHub link.
- [Preset origin feedback](preset-origin-feedback.md): fixed Presets trigger,
  retained known origin, derived Active/Modified, green/yellow badges and reload
  persistence. Existing validated partial-preset matching remains authoritative.
- [Piano focus correction](piano-key-focus.md): native pointer focus modality with
  visible Tab focus; musical selection remains independent of DOM focus.

The source worktrees remain intact. The primary workspace's 27 formatting files,
branding asset, maintenance audit and approved broader cleanup are not included.
No DSP, service-worker algorithm, factory definitions, settings contract, preset
matching policy or dependency changes were introduced by consolidation. Both
sets of edits to the shared settings-boundary browser harness were retained.

## Combined validation

- **1,382 application tests / 82 files**, all passing.
- **179 DSP/runtime checks**, four security checks, ten audio/offline asset checks
  and three metadata checks pass.
- ESLint, CSS lint, application/config/test TypeScript, production build and
  corresponding-source/license distribution validation pass.
- Pinned Emscripten rebuild check matches the shipped WASM byte-for-byte.
- Twelve notification production-browser cases pass at actual 44.1/48/96 kHz and
  across seven viewport sizes, including trusted actions, held-note release,
  retained recovery, modal focus and overflow. See
  [combined notification results](consolidated-notifications-native.json).
- A newly launched Chromium profile records the first rendered onboarding frames:
  no notification is presented before or during onboarding; queued recovery is
  shown after dismissal with its full five-second visible budget. The retained
  report is [first-frame results](consolidated-onboarding-first-frames.json).

- Four [real-service-worker notification cases](consolidated-offline-native.json)
  pass: confirmed readiness remains silent, explicit update acceptance reloads,
  update completion remains silent, and setup failure remains recoverable. The
  previous-release fixture uses the same built UI with only its generated worker
  release identity changed; it does not claim that this UI was previously deployed.

- The [full preset browser matrix](consolidated-presets-native.json) passes in
  the fresh isolated Chromium profile at actual 44.1/48/96 kHz: all 35 factories,
  edit/revert/reload, yellow/green badges, fixed width, categories and recovery
  boundaries. Exploratory runs in the long-lived shared test profile failed
  during category focus/typeahead. The original helper passes unchanged in the
  fresh profile; no application correction or tolerance relaxation was made.
  Those exploratory failures are not counted as passes.
- Original worktree source-file hashes were rechecked after copying: all 79
  inventoried source files are unchanged. Maintainer work was not staged.

Prior individual mutation, offline-upgrade and interaction evidence remains linked
from the source reports; it is historical, not silently relabeled as a new run.
Native checks use simulated MIDI and muted output. Manual listening, physical MIDI,
Firefox/Safari, VoiceOver/NVDA and all existing release qualification remain open.

## Maintainer preview

Use port **5314** for the combined build; ports 5294 and 5312 remain separate
worktree previews. The bell is deliberately absent during normal successful MIDI
and offline operation when there are no retained notifications. To preview a
recovery card without damaging saved settings, open
**http://127.0.0.1:5314/?v=999**. Close onboarding first if enabled, open the card
for details, let it expire, then reopen it through the bell. Recovery requires
explicit activation. Use the ordinary URL for routine instrument/preset checks.

Select a preset, edit a defined sound control and open Presets: the origin is
first within its category, with a yellow Modified badge. Restore the value to
return to green Active; reload to check origin persistence. Tab to a piano key,
then play another key by pointer and verify the persistent yellow focus outline
does not remain after pointer release. Keyboard Tab focus remains visible.

Nothing is merged. Original source worktrees and local changes are preserved.

## Independent review follow-up on `a866ece`

The maintainer-supplied independent review requested a narrow correction for
identical failed explicit actions suppressed after expiry, plus the single-budget
1,225-transition test timeout. See [reproduction, implementation and final
validation](pr44-notification-actions-follow-up.md). Earlier measurements above
remain historical; the review follow-up baseline is 1,421 tests / 83 files.
