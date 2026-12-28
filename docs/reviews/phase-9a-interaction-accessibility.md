# Phase 9A — interaction and accessibility

Implemented from main `f76271a`, following merged PR #41, on 2026-12-27. Phase 8 is complete following the maintainer-supplied independent approval of `5126130`; [review attribution](phase-8-lifecycle.md#closure-and-independent-review-attribution) distinguishes that approval from retained repository measurements. Phase 9A is implemented and awaiting independent review. Phase 9B has not begun.

## Working-tree recovery

The first `git status` showed only an unstaged deletion of tracked `docs/release-checklist.md`. Its index entry still existed. Restored that committed file with `git restore --worktree -- docs/release-checklist.md`, then switched to main, pulled `f76271a` and created this branch. No unrelated changes were discarded. The checklist now records Phase 8 closure and separates 9A from deferred 9B.

## Inspection and focused corrections

| Area | Existing implementation and remaining correction |
| --- | --- |
| Wheels | Existing vertical value/step mapping and arrow support retained. Mouse-only document listeners did not cover touch/pen/cancel, pointer-down used stale dragging state, and pointer/keyboard paths lacked disabled guards. Use one captured pointer with immediate down/move updates; end exactly once on up/cancel/lost capture/blur/disable/unmount. Preserve pitch-centering callback. Prevent arrow scrolling, name vertical orientation, add Home/End bounds and visible focus; keyboard pitch bends end on release/blur. |
| Piano keys | Phase 5 already supplied the authoritative shared ledger, source handback, physical QWERTY map, captured keyup and focus cleanup. Preserve it. White/sharp native buttons now carry note names, actual disabled state and visible focus. Enter/Space use that same physical-key map, suppress repeats, preserve modified browser shortcuts and end on captured keyup or focus loss without releasing another QWERTY key mapped to the same note. |
| Pointer keys | The former enter/leave-only slide path could miss cancellation or release outside. A small shared hook holds only each captured gesture's ID/current hit note/element; it is not a new note ledger. Captured movement hit-tests within this keyboard, releases the old note and starts the new one through the existing handlers. Up/cancel/lost capture/unmount retire the gesture. Disabled state rejects new presses and movement but still permits ending an already-held note. Ordinary power-off does not indiscriminately discard held pointer ownership. |
| Onboarding | Progress-dot keyboard handlers and some focus styling already existed, but an interactive Radix Tooltip had no dialog/focus lifecycle. Use the already installed Radix Dialog for modal semantics, named title/description, focus containment and Escape. Focus the heading initially and after step changes; preserve ordinary focus on unrelated rerenders. Restore the connected opener or the existing focusable power label at startup. Decorative power divs cannot receive focus. Keep existing colors, dimensions, target highlights and top/bottom positioning, with viewport bounds and scrollable content. No new UI framework. |
| Gesture initialization | Skip/Get Started/Escape and disabling the tour dispatch completion synchronously from the user event. Remove the tooltip's 200/250 ms action timers so initialization stays on the gesture stack. Phase 8's real-width checks remain authoritative, including unsupported-layout completion events. Merely unmounting a hidden tour does not dispatch completion. |
| MIDI feedback | Phase 8's adapter remains the only access/registration owner. Move its existing feedback into the toolbar via a portal and a DOM slot reference owned by App; do not copy adapter state into a store or create a second subscription. Ordinary status occupies toolbar flow, rather than a separate strip moving the instrument. Retry has a visible button treatment and remains mounted/focusable after the first error, through pending/error/success. `aria-disabled` plus an action guard rejects duplicate pending activation without disabling away focus. The live status excludes the interactive button. |
| Shared-link notice | Retain all decoder, history-marker, storage-warning and recovery semantics. Reduce padding 16→10/12 px, outer vertical margins and gap. Keep 16 px text, line height, visible focus and a 44 px minimum action. No collapsed or hidden warning text. |

No graph ownership, microphone consent, synth settings contract, MIDI ownership, DSP, oscillator scheduling or factory definitions change. The legacy key-slide fixture now sends movement to the captured original key with explicit hit testing, matching browser behavior; its musical assertions and the original 22 short-press scenarios remain.

## Verification and retained evidence

Complete quality gate passes: **1,332 application tests / 80 files**, no expected failures; application/test TypeScript, ESLint, CSS lint and production build; **179 DSP/runtime checks**, pinned WASM reproducibility, corresponding-source/license distribution validation and **ten audio/offline checks**. Static audio baselines and DSP artifacts are unchanged.

Focused component tests cover wheel capture and each ending path, disabled input, step/default prevention, note names/Enter/Space/repeats, same-note QWERTY ownership, captured cancellation and disabled releases; dialog name/description, initial/step focus, Tab containment, opener/fallback restoration, Escape, synchronous completion and unsupported width; MIDI connected/disconnected/unsupported/errors, duplicate retry rejection and stable focus through pending/error/success.

[Trusted-input Chromium results](phase-9a-native.json): Chromium **143.0.7499.4**, production app, real AudioContexts at **44.1/48/96 kHz**. Actual CDP pointer/keyboard/touch input verifies modal forward/reverse Tab containment, Escape and trusted Get Started initialization, actual filter readiness, focus restoration, toolbar retry by pointer and Enter, captured wheel movement outside its bounds with pitch centering, named-note Enter/Space holds/releases, captured glissando/outside release, ordinary held-pointer power-off/release, and touch cancellation handing back to a held MIDI owner. Unsupported 760 px startup waits for the tour's visibility timer to settle and verifies no dialog or audio initialization. MIDI ports are simulated and output is muted; this is not listening or physical-MIDI verification.

Seven notice viewports are retained: **1440×789, 1366×768, 1280×720, 1024×768, 800×600, 1920×1080, 390×844**. Recovery used trusted pointer clicks with `elementFromPoint` hit-target checks, preserving the exact saved patch and an unrelated storage canary. Measured text remains **16 px**, the button **46 px** high, and notice height decreases **12–16 px** compared with temporarily reinstating the old padding/gap on the same rendered content. Reduced outer margins additionally save 20 px. This comparison is a layout measurement, not a full historical build equivalence claim.

[Retained Phase 8 native regression results](phase-9a-lifecycle-native.json): all six production viewport/readiness/retry cases pass at actual 44.1/48/96 kHz after the toolbar/dialog changes. [Two historical implementations and eight targeted mutations](phase-9a-mutations.json) fail meaningful accessibility/capture/focus/action assertions. Removed capture/cancel/disabled guards, delayed completion, nonfocusable restoration and disappearing/unguarded retry are rejected. Matcher failures are distinguished from build/import/runtime failures.

Reproduce against the production preview and a debugging-enabled Chromium:

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/phase9a-interaction.check.mjs /tmp/phase9a-native.json
VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/phase8-lifecycle.check.mjs /tmp/phase9a-lifecycle.json
node scripts/phase9a-interaction-mutations.mjs /tmp/phase9a-mutations.json
```

Run browser scripts sequentially: their fixtures intentionally seed/clear the same origin's storage. An overlapping exploratory run invalidated the storage canary through fixture interference; the isolated final run passed. A failing focus-restoration check during development identified and corrected the nonfocusable power-div fallback. Neither issue was hidden by relaxed tolerances or static baseline regeneration.

## Outstanding work

**VoiceOver/NVDA remains manual and unverified.** Firefox/Safari, physical MIDI, physical tablet/touch/pen hardware, listening/custom LO and all deferred audio/timing/harness work remain open. Synthetic Chromium touch/pointer input does not qualify physical hardware or screen readers. Manual fragment navigation/Back qualification remains open. CSP, configuration type checking, SEO and manifest metadata belong to **Phase 9B**; none is implemented here. No mobile synthesizer interface or unrelated maintenance work was added.
