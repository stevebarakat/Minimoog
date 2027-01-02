# Approved footer and Licenses and Credits dialog

2027-01-02. Maintainer visual approval is complete. This focused follow-up belongs
to PR #46's `release/unofficial-model-d-rc` branch. Commit/push is authorized;
merge and production deployment are not.

## Reproduced cause

The old footer linked to `/audio/moog-filters/NOTICE.html` with `target="_blank"`.
The manifest's unchanged `scope: "/"` includes that path. Chrome navigation
capturing can send an in-scope new navigation to an already-installed app.
`rel="noopener noreferrer"` isolates the new context; it does not opt out of
installed-app capture.

Native UI reproduction in the maintainer's existing Chrome installation:
clicking the footer opened **Model D Synthesizer**, identifier
`com.google.Chrome.app.idemibpphagihbobmgmaojhjfidlfpdl`, at
`http://localhost:5173/audio/moog-filters/NOTICE.html`. The original instrument
remained in its browser tab. This launched an existing installation; no install
prompt or new installation was observed. The footer contains no installation API
call. The notice page's Return link restored the installed instrument.

[Chrome navigation-management documentation](https://developer.chrome.com/docs/capabilities/pwa-navigation-management)
describes this behavior. No PWA scope, installation, OS-association, browser
preference or service-worker change is necessary.

## Approved implementation

- Footer controls: **About**, **Licenses and Credits**, **Source Code**. Existing
  Lucide icons, repository destination, responsive Row spacing and keyboard focus
  outlines remain. Normal text uses the existing primary text token, with pink
  hover. The visible personal copyright line is removed.
- Decorative empty, aria-hidden spans replace literal pipes/JSX spaces. The final
  approved preview uses 2px × 12px lines at 0.4 opacity with the primary text token;
  Row centers them. They hide at the existing <=760px breakpoint so narrow wrapped
  footers cannot leave separator-only rows.
- About retains the non-affiliation disclaimer and displays the original filter
  copyright, adaptation credits, LGPL-2.1-or-later/warranty notice and license
  references. [LGPL 2.1 section 6](https://opensource.org/license/lgpl-2-1) calls for
  runtime copyright inclusion and a license reference, without specifying a
  permanent footer location. The full distributed notices remain accessible.
- Licenses and Credits is an explicit Radix Dialog trigger, with no navigation
  URL. It reuses About's overlay, sizing/scrolling, notification pause and
  focus-containment/restoration pattern. Its heading names the dialog. The
  maintainer removed the introductory description; the unused description
  reference is explicitly omitted rather than announcing a dangling ID.
- Visible credits reuse the authoritative notice page's three opening paragraphs
  (copyright, adaptation and license/warranty). Complete LGPL and application MIT
  texts are expandable. Source hard wraps reflow as paragraphs, preserving every
  non-whitespace character; original downloadable license files are unchanged.
- A collapsed **Source code and legal files** section retains explicit downloads
  of the original readable notice, full licenses, detailed filter notices,
  upstream Unlicense, C source, build script/README, checksums and AudioWorklet.
  Deployment comparisons and engineering/regression history stay in those files
  and developer documentation, rather than in the user-facing dialog.
- The obsolete retired-ribbon section is removed from current root third-party
  notices because that code is no longer distributed. Existing historical review
  evidence and prior Git history are unchanged. No active third-party license
  grant or copyright is removed.

No new dependency, audio/DSP behavior, preset/settings changes or PWA lifecycle
changes are included. Authoritative content is embedded from the existing files;
there is no runtime legal-content fetch or second maintained legal-text copy.

## Verification and preservation

Four Footer component regressions cover ordering, decorative controls, both modal
lifecycles, exact disclaimer and current attribution, complete LGPL/MIT wording,
paragraph reflow, explicit downloads, no navigation, absence of engineering
history, focus containment and Escape/Close restoration. The stale introductory
sentence assertion is reconciled with the approved heading-only dialog.

Native Chrome and the existing installed **Model D Synthesizer** at
`localhost:5173/` verified trusted modal activation, unchanged instrument URL,
keyboard expansion of LGPL and Escape restoration. The installed app explicitly
restored focus to the licenses trigger. Native Page Down visibly scrolled the
long license inside its dialog; wheel automation was unavailable on that OS app
surface, so no standalone wheel result is claimed. No new install/uninstall was
performed. Screen-reader qualification remains deferred, not passed.

The final gate is run in an isolated candidate worktree, excluding the
maintainer's unrelated Welcome, utility/stylesheet formatting and historical
Phase 9B note. Before validation, all primary-checkout changes were backed up as
an archive, binary patch and file hashes under `/tmp/approved-footer-before-commit*`.
Final gate: **1,434 application tests across 85 files**, **179 DSP/runtime
checks**, four security checks, four metadata checks and ten audio/offline asset
checks pass. ESLint, CSS lint, application/configuration/test TypeScript,
production build, published licensing/source validation and pinned Emscripten
4.0.14 byte-identical WASM verification pass.

The initial full suite exposed a source-guard false positive: legal/download
anchor destinations were classified as unversioned audio loads. The guard now
excludes literal href attributes within anchor tags, while retaining rejection
of raw worklet/WASM URLs in runtime code. A focused fixture explicitly verifies
that direct worklet/WASM loads and an ordinary variable named href are still
reported. No production audio helper or PWA policy is changed. The final complete
suite passes with this test-only correction.

No remaining local validation blocker was found. Independent review/CI and the
previously deferred screen-reader qualification are not marked as completed by
this commit.
