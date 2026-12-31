# Unofficial public-release preview

Initially prepared as local, uncommitted work after merged PR #45 (`fde0889`).
The maintainer approved this presentation on 2026-12-31 and subsequently authorized
a release-candidate branch, commit, PR and HTTPS preview. See the
[release-candidate report](release-candidate.md) for current verification and scope. This is a public-facing description/asset change, not rebranding of
internal modules or another application architecture phase.

## Changed references

| Surface | Current treatment |
| --- | --- |
| HTML title, SEO, OG, Twitter and site name | **Unofficial Minimoog Model D Recreation**; independent/unaffiliated descriptions, descriptive image alternatives, canonical `https://www.minimoog.app/` retained |
| Welcome | Standalone independent/unofficial introduction, without directing users to About; tour IDs, ordering and gesture initialization unchanged |
| About / footer | User-approved, compact footer About trigger opens the existing Radix Dialog presentation with the exact requested disclaimer. Existing copyright, filter credits, license and repository links remain |
| Unsupported-layout message | Short unofficial wording and a current unbranded screenshot; existing viewport gating remains |
| README and documentation landing | Descriptive title and exact disclaimer, restrained fidelity wording and current screenshot. Remove the original-hardware photo from active README promotion; retain legitimate reference/manual and third-party credits |
| Manifest | Descriptive full name, **Model D (Unofficial)** short name and unaffiliated description; same start URL, scope, standalone display, icon URL/type/bytes and browser-derived identity |
| Social/PWA/mobile screenshots | Direct browser captures of the current unbranded wooden enclosure, **1257×654** full screenshot and a proportionately scaled **760 px** mobile-message image. Existing URLs retained; actual manifest dimensions verified |

Exact disclaimer, reproduced in About, README and the documentation landing:

> This is an independent, noncommercial, open-source recreation inspired by the Minimoog Model D. It is not affiliated with, endorsed by, or sponsored by Moog Music or inMusic. All trademarks belong to their respective owners.

Welcome uses a self-contained shorter introduction with no About reference; the full disclaimer is not repeated across
the instrument. The statement describes this project and does not replace or add
restrictions to its existing MIT/LGPL/third-party license assignments.

## Intentionally retained references and decisions

- The maintainer explicitly chose to **keep the existing red icon for now**.
  No replacement logo, monogram or artwork was invented. Its PNG, favicon/touch
  links, manifest path, accurate 513×513 declaration and MIME type are unchanged.
- `minimoog.app`, GitHub repository, component/directory/function/type names,
  local-storage keys, cache identifiers and URL/shared-patch behavior are unchanged.
- Factory presets, including names/descriptions that say “Authentic Minimoog”,
  are unchanged under the explicit preset-preservation boundary. Their wording
  remains a public-facing topic for a separately approved decision.
- Historical documentation, screenshots in review evidence, original fixtures,
  manufacturer manuals, technical filter names, copyright/attribution, C/WASM,
  corresponding source, license texts and build tooling remain intact.
- **Remaining asset decision:** `/images/minimoog-logo.webp` still exists for the
  legacy worker fixture and dormant internal Logo component. The original
  `/images/minimoog-real.webp` hardware photo also remains publicly addressable
  though removed from active README promotion. Neither is rendered by the current
  instrument or current promotional screenshots. Retiring those URLs requires a
  separate compatibility/history decision; no silent removal is made here.
- The user-owned `cursor.svg` deletion is preserved, not introduced by this work.

## Existing local work and scope

All 29 pre-existing local-change records were backed up before edits. The 24
formatting files, local Phase 9B closure note, wooden-panel styling and MidPanel's
logo removal remain unchanged. The one syntax-only adjustment is `width: 0px` →
`width: 0` in the already modified, dormant Logo CSS to satisfy Stylelint while
preserving the same visual value. The backup is outside the checkout at the path
recorded in `/tmp/minimoog-unofficial-backup-path`.

Only release copy/metadata, screenshot assets, the user-approved About surface and
focused verification are added. No audio behavior, factory data, graph ownership,
input scheduling, settings schema, service-worker implementation or dependency is
modified. About uses the existing modal-notification pause helper, does not open
automatically, and exposes only descriptive information. Its backdrop respects the
existing first-interaction guard so opening/dismissing About does not power audio.

## Validation

Complete gate: **1,423 application tests / 84 files**, **179 DSP/runtime checks**,
four security checks, four metadata checks, ten audio/offline checks; lint, CSS
lint, application/configuration/test TypeScript, production build, distribution /
LGPL corresponding-source validation and byte-identical WASM rebuild all pass.
No static audio baseline is regenerated.

Two new Footer tests cover the exact named/described disclaimer, explicit opening,
Tab containment, Escape/Close restoration and retained attribution links. Metadata
checks independently pin the unofficial title/descriptions, original domain/icon,
manifest identity fields and declared-versus-actual image dimensions.

[Native browser evidence](unofficial-release-browser.json) and the
[reproduction probe](unofficial-release-browser.check.mjs) verify trusted About
clicks, keyboard focus/restoration, backdrop dismissal without audio initialization,
held QWERTY release inside the dialog, exclusion of new musical shortcuts while
reading, actual 48 kHz worklet readiness, seven viewport sizes and offline About /
page reload. Chromium reports **no installability errors** and the parsed manifest
has the expected name and rooted identity.

**OS installation limitation:** this test-browser build advertises but does not
implement `PWA.install` on either page or browser endpoints (`-32601`). No OS app
was installed, and an actual OS install/standalone launch is not claimed. A manual
install and installed-app reopen remain on the checklist below. Browser offline
cold reload and manifest/installability are independently verified, not inferred
from the unsupported install command.

Additional native verification: [all twelve notification cases](unofficial-release-notifications.json)
pass at actual 44.1/48/96 kHz and across the existing viewport matrix.
[Current and legacy worker upgrades](unofficial-release-upgrades.json) pass at
actual 48 kHz, including failed-install rollback, dismissed/reopened explicit
update approval, two-window replacement, filtered offline audio and cached CSP.
The additional branding assertions require the new title/About control in both
windows, exact current screenshot bytes and the unchanged icon in the offline
cache. The [temporary upgrade-driver patch](unofficial-release-upgrade-driver.diff)
retains the existing harness and uses trusted audio gestures; original scripts
and historical fixtures are not modified.

Run the browser probe after a production build with a dedicated CDP profile:

```sh
VOICE_APP_URL=http://127.0.0.1:5341 VOICE_BROWSER_URL=http://127.0.0.1:9288 node docs/reviews/unofficial-release-browser.check.mjs /tmp/unofficial-native.json
```

All public/audio files, root/filter notices, license texts, icon bytes, factory
preset data, URL/state adapters and existing historical fixtures are unchanged
from the starting workspace. The existing generated release manifest automatically
includes the new metadata/artwork; no service-worker or cache-identity code changed.

## Maintainer review checklist

- [ ] Review the unbranded wood panel and current screenshots. No replacement brand
  should appear; confirm the retained red icon is acceptable for release.
- [ ] Open footer About, read the exact disclaimer, Tab, Escape and Close; verify
  focus returns without powering on or interrupting held-note release.
- [ ] Check Welcome and the 390 px unsupported-layout message; the desktop/tablet
  instrument design and the >760 px operating boundary should be unchanged.
- [ ] Review browser/social title, preview image and installed-name wording.
- [ ] Install from a supporting browser, launch standalone, close/reopen offline,
  then test an explicit approved update across windows. OS install remains manual.
- [ ] Decide separately whether to retire the legacy logo/hardware-photo URLs and
  revise preserved preset display names. These decisions were not assumed.
- [ ] Preserve all existing physical MIDI/microphone, Firefox/Safari, VoiceOver/NVDA,
  listening/hardware and final release qualification tasks; none is marked complete.
