# Preset origin and modification feedback

2026-12-30. Approved implementation on **`feat/preset-origin-feedback`**, in
**`/tmp/minimoog-preset-origin`**, based on main / merged PR #43 (`8812e6c`).
Changes remain uncommitted for maintainer preview. No push or PR. Notification UX,
branding, maintenance cleanup and the primary workspace's existing changes are
separate and untouched. This preview intentionally contains main's existing
notifications and branding rather than incorporating those other worktrees.


**Consolidation update:** The separate-worktree preview description above is historical. The notification redesign, preset-origin feedback (including yellow Modified badges) and piano-focus fix are now combined on `feat/consolidated-ui`. See [combined verification](consolidated-ui-verification.md) for the current preview and review status. Original worktrees are preserved.

## Behavior and ownership

The closed trigger contains only **Presets**, with the original icon, chevron and
dropdown styling. The accessible name discloses the origin and **Active** or
**Modified** status. A patch with no origin is announced as **Custom patch**.
The originating row remains selected and sorts first within the current category;
an origin outside that category is not inserted into the filtered results.
Active uses the existing green `active-label`; Modified retains the existing badge shape with a preset-scoped yellow
(`#ffc857`) background and dark text, as subsequently requested. Shared badge
styles and the green Active badge are unchanged.

`presetId` now records the originating factory rather than asserting that the
current sound still matches it. Ordinary setters preserve and persist this ID.
`usePresetsDropdown` derives a primitive modification result from the unchanged
`matchingPresetId` helper. Restoring the preset-defined sound values restores
Active without selecting the preset again. There is no stored dirty flag, second
patch snapshot, new dependency or additional audio state.

The validated partial-preset matcher, factory definitions, conversion and settings
contract are unchanged. Omitted fields remain unconstrained; historical transport
defaults and all existing control classifications remain:

- Pitch wheel, tuner, main-output enable, the separate `auxOutput` fields and
  external-input fields are excluded performance/utility controls.
- Modulation wheel, tuning, glide, oscillator/mixer sound controls, filter,
  envelopes, LFO/modulation and effects affect matching when preset-defined.
- The visible **Aux Output (Effects)** switch controls `effectsEnabled`, a sound
  parameter. It is distinct from the excluded `auxOutput` fields.

## Persistence and boundaries

Startup accepts an exact known factory ID as possible origin metadata, even when
its saved sound is Modified. Unknown, empty, malformed and unavailable IDs are
rejected. The existing bare `lastLoadedPresetId` key is retained; synth JSON and
shared/exported patches still exclude identity metadata.

Factory application still validates the supplied patch and claimed factory using
the existing matcher. URL application without an asserted factory, corrupted
synth-settings recovery, explicit identity clearing and reset retain their
existing invalidation policies. Normal startup with no saved patch still applies
the configured startup preset.

Accepted compatibility limits: known-but-mismatching saved IDs now indicate a
possible modified origin rather than being discarded as stale. Previously
cleared IDs are not reconstructed, even if the sound matches a factory. Metadata
is display provenance, never authorization to reapply a factory or reset sound.
Guarded storage remains best effort; unavailable/partially failing storage cannot
provide durability guarantees beyond the existing contract.

## Verification

- **62 focused tests / three files** pass, including all **35 fresh factory
  selections**, repeated selection and **1,225 ordered transitions**. Assertions
  cover both retained origin and actual partial matching, edit/revert/reload,
  classifications, strict filtering, immutable imported ordering, accessible
  labels, custom patches, unknown IDs, URL invalidation and settings repair.
- Complete application suite: **1,358 tests / 80 files**, all passing.
- Application/configuration/test TypeScript, ESLint, CSS lint and production build
  pass. Four security checks, ten audio/offline asset checks, three metadata checks
  and corresponding-source/license distribution validation pass. No static audio
  baseline or numerical tolerance was changed; DSP/WASM sources are unchanged.
- [Five assertion-rejected mutations](preset-origin-mutations.json) cover the
  historical edit-clearing implementation, historical reload rejection of a
  modified origin, an always-Active status, wrongly excluding modulation wheel,
  and variable trigger text. Each source file was restored byte-for-byte.
- [Native production checks](preset-origin-native.json) pass at actual **44.1,
  48 and 96 kHz**, with all 35 factories selected through trusted pointer input at
  each rate. The closed trigger is consistently **138.109375 CSS px** across
  factory names, Active/Modified states and supported widths **1440/1024/800**.
  They verify repeated selection, edit/reload/revert, utility exclusions, visible
  Aux Output sound semantics, badge matching, category filtering, unknown ID
  rejection, repair and URL clearing. Category selection uses trusted native
  select typeahead, avoiding OS-specific popup-arrow behavior. Utility switches
  are restored before subsequent voice-count checks; the tuner's legitimate
  extra oscillator is not treated as a persistent-voice defect.
- [Twelve startup/reload checks](preset-origin-startup-native.json) pass across
  all three rates for pitch bend/release, tuner, main-output enable and sound edits.
  The old drag fixture could remain centered without generating a bend; it now
  uses the supported keyboard-wheel bend/release path while retaining exact
  nonzero/center assertions. No wheel production behavior changed.

Native tests use simulated MIDI and muted hardware sinks. These results do not
claim physical MIDI, listening or screen-reader verification. The broader
`settings-boundaries` identity assertions are adapted to the new policy and lint
checked; its whole historical boundary matrix is not claimed as rerun here.

Reproduce after `npm run build` and serving production preview on port 5310:

```sh
npm run test:run -- src/utils/__tests__/settingsValidationC.test.ts src/components/PresetsDropdown
VOICE_APP_URL=http://127.0.0.1:5310 VOICE_BROWSER_URL=http://127.0.0.1:9271 node scripts/preset-origin.check.mjs /tmp/preset-origin-native.json
VOICE_APP_URL=http://127.0.0.1:5310 VOICE_BROWSER_URL=http://127.0.0.1:9271 node scripts/startup-identity.check.mjs /tmp/preset-origin-startup-native.json
```

## Maintainer preview

Preview: **http://127.0.0.1:5310/**. Enable power, then open Presets.

- [ ] Check the compact trigger, unchanged category styling, origin-first ordering
  and readable green Active / yellow Modified badges.
- [ ] Select a factory, edit a defined sound control, reload and restore its value.
  Confirm the origin survives, Modified persists and Active returns on restoration.
- [ ] Check utility controls versus modulation wheel and the visible Aux Output.
- [ ] Filter to the origin's category and another category; confirm strict results.
- [ ] Verify keyboard operation and accessible origin/status naming with VoiceOver
  or NVDA. Confirm edits do not move focus or generate notification feedback.

All existing manual release verification remains outstanding. No unrelated
notification, branding, cleanup, MIDI, scheduling, DSP or preset-definition changes
are included.

## Yellow badge follow-up

The maintainer requested yellow Modified feedback after the initial matrix. The
color override is scoped to Presets and leaves shared badge styles and green Active
unchanged. Ten component tests, CSS lint and the production build pass. A
[focused 48 kHz native smoke](preset-origin-yellow-native.json) verifies the
yellow background (`rgb(255, 200, 87)`), unchanged green Active, fixed trigger
width and edit/reload/revert behavior. The original three-rate evidence above
predates this color-only amendment. Latest fresh preview: **http://127.0.0.1:5312/**.
Changes remain uncommitted.
