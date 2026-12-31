# Unofficial Model D release candidate

2026-12-31. Base: current `origin/main` after PR #45 (`fde0889`). Branch:
`release/unofficial-model-d-rc`. Includes the independently committed unsupported
Web MIDI notification correction `be2ba75`; no production deployment or merge is
authorized. All nine implementation phases remain complete; this candidate is for
independent review and manual release qualification.

## Approved presentation and preservation

The [presentation inventory](unofficial-release-preview.md) describes the approved
unbranded wooden enclosure, logo removal, screenshots, descriptive page/social/PWA
metadata, Welcome, footer About and exact independent-project disclaimer. Welcome
now says “Welcome!” and supplies its own affiliation statement without mentioning
About, which cannot be reached while the tour is modal. About remains separately
available from the footer after onboarding, including on unsupported layouts.
The existing red icon, domain and repository name are retained by explicit decision.

Internal identifiers, storage/cache keys, shared URLs, preset definitions, origin
metadata, notifications, piano focus, MIDI and audio lifecycle are preserved. No
DSP, algorithm, service-worker or dependency changes are included. LGPL source,
notices, upstream credits and reproducible build tooling remain intact. The
maintainer's intentional unused cursor asset deletion is included; current runtime
references were checked before staging it.

The primary checkout initially had 52 local file states. A recoverable
archive, binary patch and hashes were saved under `/tmp/minimoog-before-release-candidate*`.
The 24 `src/utils` formatting files, formatting-only Panels stylesheet change and
pre-existing historical Phase 9B closure note stay outside the candidate commits.
They are neither discarded nor overwritten. The initial MIDI-only commit remains
separate. A clean candidate worktree at `5912f07` passed the same complete gate and native
production probe without those local formatting changes; its working tree stayed
clean. Subsequent candidate commits only record this verification evidence.

## Reproduced Safari corrections

Native Safari UI reproduced both findings on the development preview, with a
short window approximately 2075×414 including browser chrome:

- Pointer-opening Options leaves page focus in Safari. Escape previously had no
  handler at that location. An Options-only open-lifetime document listener closes
  it and returns focus to its trigger. It is removed when closed/unmounted, does
  not toggle preferences, and does not change other dropdowns or musical input.
- Centering the oversized controls inside their height-limited scroller placed the
  top row above the reachable origin. Aligning to the start preserves the scroll
  architecture and makes the first row reachable. A 4 rem page-bottom allowance
  lets the last piano keys scroll above the fixed footer without shrinking the
  instrument or moving the footer. Native Safari verified top-row reachability,
  full keyboard bottoms above the footer, and Options Escape/focus restoration.

Three focused Options regressions cover page focus, a focused option, and closed
state. Historical main fails the first two meaningful dismissal assertions (2
failures / 1 pass). The corrected implementation passes all three.

## Automated and native verification

Full gate: **1,431 application tests / 85 files**, **179 DSP/runtime checks**,
**4 security**, **4 metadata**, **10 audio/offline checks**. ESLint, Stylelint,
application/configuration/test TypeScript, production build, LGPL distribution
validation and pinned Emscripten **4.0.14** byte-identical WASM rebuilding pass.
Static audio baselines are unchanged.

[Candidate Chromium browser evidence](release-candidate-browser.json) retains 18
cases: exact About copy, focus containment/restoration, trusted backdrop and piano
interactions, actual 48 kHz filter readiness, seven About viewport sizes, six
Options/short-window cases (including 800×400), valid manifest/installability and
offline reload. The [probe](unofficial-release-browser.check.mjs) waits for presented
and focused dialogs before backdrop interaction, and observes offline dialog
mounting before reading content. These correct probe timing assumptions rather
than add application delays. Production CSS selectors do not rely on development
class names.

The [notification browser suite](release-candidate-notifications.json) passes all 12 cases at actual 44.1/48/96
kHz. Unsupported-MIDI silence was independently observed through native Safari UI
and is covered by `be2ba75`'s tests; supported permission/initialization failures
remain actionable. Routine readiness notifications remain suppressed.

[Candidate current-main and legacy pre-PR #7 service-worker upgrades](release-candidate-upgrades.json)
pass against the clean committed build with production headers: failed-install rollback, dismissed/reopened explicit
update approval, two-window replacement, actual 48 kHz filter readiness and filtered
offline audio, exact current screenshots and unchanged icon. The
[driver patch](release-candidate-upgrade-driver.diff) adds branding assertions and
foregrounds the test tab before trusted audio input; the first background-tab run
timed out waiting for readiness and is not counted as a pass. No application
activation/reload behavior changed. Earlier retained
[upgrade evidence](unofficial-release-upgrades.json) remains historical evidence,
not a substitute for candidate verification.

## Measured production build differences

[Exact clean-build comparison](release-candidate-build-comparison.json), relative
to merged main `fde0889`, using the same installed dependency tree:

| Shipped files | Main bytes (gzip) | Candidate bytes (gzip) | Raw difference |
| --- | ---: | ---: | ---: |
| JavaScript, 16 files including worker assets | 622,794 (188,698) | 623,896 (188,961) | +1,102 |
| CSS, 2 files | 59,896 (13,628) | 59,620 (13,570) | −276 |
| Promotional screenshots, 2 files | 115,356 | 150,770 | +35,414 |

These are artifact-size observations, not performance measurements or claims.

## Remaining manual release qualification

Use the Vercel HTTPS branch preview linked from the PR. Do not infer a production
release from a passing automated gate. Full Safari and Firefox manual testing,
VoiceOver/NVDA, physical MIDI/microphone, listening/hardware calibration, OS PWA
installation/standalone reopen and all existing deferred fidelity/timing/harness
work remain open. Chromium's `PWA.install` command is unavailable (`-32601`);
manifest installability and browser offline reload pass, but OS installation is
not claimed. Local HTTP production CSP upgrading is a separate existing limitation;
no browser settings or production policy were weakened to accommodate it.

The dormant legacy logo and hardware-photo asset URLs, retained preset wording,
and the current red icon remain explicit public-facing decisions rather than
unilateral cleanup targets.
