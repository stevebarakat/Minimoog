# Phase 9A — interaction and accessibility

Implemented from main `f76271a`, following merged PR #41, on 2026-12-27. Phase 8 is complete following the maintainer-supplied independent approval of `5126130`; [review attribution](phase-8-lifecycle.md#closure-and-independent-review-attribution) distinguishes that approval from retained repository measurements. **PHASE 9A — COMPLETE**, following independent approval of `29080f7` and merged PR #42 (`5193bb8`). The approval is maintainer-supplied evidence from the development conversation on 2026-12-28; raw independent reviewer scripts/artifacts were not supplied. Repository-retained measurements below remain implementation evidence. Phase 9B has not begun.

## Working-tree recovery

The first `git status` showed only an unstaged deletion of tracked `docs/release-checklist.md`. Its index entry still existed. Restored that committed file with `git restore --worktree -- docs/release-checklist.md`, then switched to main, pulled `f76271a` and created this branch. No unrelated changes were discarded. The checklist now records Phase 8 closure and separates 9A from deferred 9B.

## Inspection and focused corrections

| Area | Existing implementation and remaining correction |
| --- | --- |
| Wheels | Existing vertical value/step mapping and arrow support retained. Mouse-only document listeners did not cover touch/pen/cancel, pointer-down used stale dragging state, and pointer/keyboard paths lacked disabled guards. Use one captured pointer with immediate down/move updates; end exactly once on up/cancel/lost capture/blur/disable/unmount. Preserve pitch-centering callback. Prevent arrow scrolling, name vertical orientation, add Home/End bounds and visible focus; keyboard pitch bends end on release/blur. |
| Piano keys | Phase 5 already supplied the authoritative shared ledger, source handback, physical QWERTY map, captured keyup and focus cleanup. Preserve it. White/sharp native buttons now carry note names, actual disabled state and visible focus. Enter/Space use that same physical-key map, suppress repeats, preserve modified browser shortcuts and end on captured keyup or focus loss without releasing another QWERTY key mapped to the same note. |
| Pointer keys | The former enter/leave-only slide path could miss cancellation or release outside. Following review, one keyboard-level map holds each pointer ID/current hit note/capture element; first arrival/final departure alone reaches the existing pointer-note ledger. Per-key gesture ownership in `9abec5e` is superseded. Captured movement hit-tests within this keyboard, releases the old note and starts the new one through the existing handlers. Up/cancel/lost capture/unmount retire the gesture. Disabled state rejects new presses and movement but still permits ending an already-held note. Ordinary power-off does not indiscriminately discard held pointer ownership. |
| Onboarding | Progress-dot keyboard handlers and some focus styling already existed, but an interactive Radix Tooltip had no dialog/focus lifecycle. Use the already installed Radix Dialog for modal semantics, named title/description, focus containment and Escape. Focus the heading initially and after step changes; preserve ordinary focus on unrelated rerenders. Restore the connected opener or the existing focusable power label at startup. Decorative power divs cannot receive focus. Keep existing colors, dimensions, target highlights and top/bottom positioning, with viewport bounds and scrollable content. No new UI framework. |
| Gesture initialization | Skip/Get Started and disabling the tour dispatch completion synchronously from activation-eligible user input. Escape also closes synchronously, but Escape alone does not supply browser user activation; cold audio may remain suspended until a subsequent eligible gesture. Remove the tooltip's 200/250 ms action timers so initialization stays on the gesture stack. Phase 8's real-width checks remain authoritative, including unsupported-layout completion events. Merely unmounting a hidden tour does not dispatch completion. |
| MIDI feedback | Phase 8's adapter remains the only access/registration owner. Move its existing feedback into the toolbar via a portal and a DOM slot reference owned by App; do not copy adapter state into a store or create a second subscription. Ordinary status occupies toolbar flow, rather than a separate strip moving the instrument. Retry has a visible button treatment and remains mounted/focusable after the first error, through pending/error/success. `aria-disabled` plus an action guard rejects duplicate pending activation without disabling away focus. The live status excludes the interactive button. |
| Shared-link notice | Retain all decoder, history-marker, storage-warning and recovery semantics. Reduce padding 16→10/12 px, outer vertical margins and gap. Keep 16 px text, line height, visible focus and a 44 px minimum action. No collapsed or hidden warning text. |

No graph ownership, microphone consent, synth settings contract, MIDI ownership, DSP, oscillator scheduling or factory definitions change. The legacy key-slide fixture now sends movement to the captured original key with explicit hit testing, matching browser behavior; its musical assertions and the original 22 short-press scenarios remain.

## Original 9abec5e verification and retained evidence

Complete quality gate passes: **1,332 application tests / 80 files**, no expected failures; application/test TypeScript, ESLint, CSS lint and production build; **179 DSP/runtime checks**, pinned WASM reproducibility, corresponding-source/license distribution validation and **ten audio/offline checks**. Static audio baselines and DSP artifacts are unchanged.

Focused component tests cover wheel capture and each ending path, disabled input, step/default prevention, note names/Enter/Space/repeats, same-note QWERTY ownership, captured cancellation and disabled releases; dialog name/description, initial/step focus, Tab containment, opener/fallback restoration, Escape, synchronous completion and unsupported width; MIDI connected/disconnected/unsupported/errors, duplicate retry rejection and stable focus through pending/error/success.

[Trusted-input Chromium results](phase-9a-native.json): Chromium **143.0.7499.4**, production app, real AudioContexts at **44.1/48/96 kHz**. Actual CDP pointer/keyboard/touch input verifies modal forward/reverse Tab containment, Escape after preceding Tab input and trusted Get Started initialization, actual filter readiness, focus restoration, toolbar retry by pointer and Enter, captured wheel movement outside its bounds with pitch centering, named-note Enter/Space holds/releases, captured glissando/outside release, ordinary held-pointer power-off/release, and touch cancellation handing back to a held MIDI owner. Unsupported 760 px startup waits for the tour's visibility timer to settle and verifies no dialog or audio initialization. The original `escapeGestureInitialization` field reflected preceding Tab activation; it does not establish that Escape alone activates the browser. MIDI ports are simulated and output is muted; this is not listening or physical-MIDI verification.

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

## PR #42 REQUEST CHANGES correction — 2026-12-28

Source: maintainer-supplied independent review of **`9abec5e`**, provided in the development conversation. Reviewer raw scripts/artifacts were not supplied. The review reports three blocking two-contact sequences; each was independently reproduced in repository tests before changing production code. Their assertions include modeled oscillator pitch and VCA gain, rather than only highlighted keys. Native rendered-audio evidence is distinguished below.

| Sequence | Reproduction at 9abec5e | Correct result after the first contact lifts |
| --- | --- | --- |
| A slides C4→D4; B presses C4; A lifts | Origin C4's per-key gesture slot was still occupied by A, so B was rejected. | B continues C4. |
| A holds C4; B slides F4→C4→D4 and lifts | B leaving shared C4 removed A's pointer-note ownership; no C4 remained to hand back. | A continues C4. |
| A slides C4→D4; B presses D4; A lifts | Shared D4 was released even though B still held it. | B continues D4. |

**History distinction:** lack of pointer-ID/ref-count semantics predates PR #42. Replacing the keyboard implementation with pre-PR main `f76271a` makes the simple valid sequence “two contacts press C4; first lifts; second remains” fail its audible-gate assertion. PR #42's per-key single-gesture slot additionally introduced the origin-key rejection in sequence 1 and expanded the older shared-note limitation into captured touch glissandi. The final-step `%` parsing error and the documentation's Escape-activation inference were introduced by PR #42. Progress dots preceding primary navigation was older DOM order; the dialog made its keyboard cost prominent. Disabling onboarding in the MIDI harness corrects an older fixture omission exposed by the intended modal focus guards, not a MIDI engine defect.

### Pointer ownership and compatibility

`Keyboard` owns one input-contact map keyed solely by native pointer ID. Each entry contains its current hit note and original capture button. White/sharp keys no longer instantiate separate gesture owners. Joining an already-held note does not retrigger or reorder that note. Leaving/lifting a contact releases the existing `pointer:note` entry only after its final contact leaves. New distinct-note arrivals retain the existing monophonic last-note priority and source-aware handback through `useKeyboardHandlers`/`useEnvelopes`. There is no second audio gate, note priority store, envelope, oscillator or polyphony.

Capture remains on the original native button while tracking is keyboard-wide. Multiple IDs can capture the same button independently. This preserves native disabled-button click behavior during power transitions. Up/cancel/lost capture are resolved by ID; unknown/duplicate endings and duplicate downs cannot remove or replace a surviving contact. Captured movement outside the keyboard releases that contact's note but permits reentry. Supported tablet changes retire captures on removed keys, while whole-keyboard unmount/layout hiding empties contacts through the existing note cleanup. Unchanged power semantics retain legitimate held contacts, block admission while the controls are disabled, and process their releases while off. MIDI and physical keyboard owners remain separate in the original ledger.

The native power fixture consumes the existing first-interaction startup path and waits for both actual suspension and disabled keys before exercising steady off-time admission. It does not redefine initial autostart or browser suspension. No production change was made to `useInstrumentPower`, `useFirstClickDetection`, MIDI admission, DSP, presets or Phase 9B.

### Onboarding and harness corrections

Percentage coordinates are converted using the actual viewport dimensions before positioning the final unanchored dialog. Primary navigation precedes progress dots in DOM/tab order; flex ordering keeps the existing visual arrangement. The native harness waits for completed dialog animations, full opacity and stable bounds across animation frames before clicking. Geometry uses the hit-test helper's center coordinate directly and retains a 2 px center criterion; it does not add half the width twice.

Escape closes synchronously but is excluded as a source of browser user activation. Earlier native runs pressed Tab before Escape, so their activation flag was not evidence for Escape alone. The new cold-Escape case observes activation independently and checks subsequent power operation. Actual autoplay permission determines whether a cold context is suspended. Get Started/Skip remain direct gesture paths; unsupported-layout gating is unchanged.

`scripts/midi-readiness.check.mjs` now seeds preferences with onboarding disabled before instrument input and asserts no dialog is present. It preserves existing pitch, silence, handback, panic and power assertions; no numerical threshold was weakened.

### Current verification

Complete quality gate: **1,344 application tests / 80 files**, application/test TypeScript, ESLint, CSS lint, production build, **179 DSP/runtime checks**, pinned reproducible WASM comparison, source/license distribution validation and **ten audio/offline checks**. DSP source, WASM, presets and static audio baselines remain unchanged.

Focused tests cover all three reported sequences; final up/cancel/lost-capture ownership, foreign/duplicate IDs, same-note shared contacts, handback through keyboard and MIDI, disabled admission with off-time release, unmount and capture-target removal on tablet layouts. JSDOM events now carry explicit pointer IDs through a small test helper; the older short-press fixture no longer models multiple simultaneous contacts with an undefined ID. The final-step geometry and primary-before-progress tab order have focused regressions.

[Historical and focused mutation rejection](phase-9a-rereview-mutations.json): all three `9abec5e` sequences fail meaningful pitch/gate assertions; `f76271a` rejects the pre-existing shared-C4 case; historical progress-first navigation fails focus order. Four targeted mutations (premature shared-note release, clearing every contact on one ending, replacing a duplicate ID and treating percentages as pixels) are rejected. [The original ten rejection checks also pass again](phase-9a-rereview-original-mutations.json); this does not close the remaining non-blocking review gaps.

[Trusted native multitouch/audio evidence](phase-9a-rereview-touch-native.json): **21 retained records** across actual **44.1/48/96 kHz**, Chromium 143.0.7499.4. All nine sequence/rate combinations retain nonzero filtered production output and the correct surviving pitch; final releases produce exact measured silence. The analyser measures the production output before a muted test sink, with the existing two-cent OSC1 detune and existing sample-span-derived zero-crossing bound. Additional cases verify shared-contact cancellation handback to physical keyboard/MIDI owners, off-time release/admission, layout hiding, context reuse and new operation. Native pointer traces assert trusted events and multiple pointer IDs. CDP `touchEnd` identifies the lifted contact; it is not a list of remaining contacts. These are rendered app measurements, not only worklet messages or internally running oscillators.

[Updated interaction evidence](phase-9a-rereview-native.json): **13 cases pass**, including usable-dialog waits, the corrected final-step viewport center, and a fresh Escape case with no prior activation. In that cold case activation was false before and after Escape, while this browser still allowed the context to run; autoplay permission is not equivalent to an activation event. Original native fields must not be read as a universal Escape-to-audio guarantee. [Updated MIDI/audio evidence](phase-9a-rereview-midi-native.json): **all 24 existing native cases pass at actual 44.1/48/96 kHz**, including early readiness, release before readiness, pending filter, OSC3 handback, disconnect/orphan callbacks, publication and explicit power policy. Onboarding is disabled before keyboard input; original pitch/silence tolerances are unchanged. Browser fixtures share origin storage and must not overlap.

```sh
VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/phase9a-multitouch.check.mjs /tmp/pr42-touch.json
VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/phase9a-interaction.check.mjs /tmp/pr42-interaction.json
VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/midi-readiness.check.mjs /tmp/pr42-midi.json --rate=44100 --rate=48000 --rate=96000
node scripts/phase9a-rereview-mutations.mjs /tmp/pr42-mutations.json
```

**Retained non-blocking work:** long MIDI access-error strip/toolbar wrapping and remaining review mutation gaps stay in release qualification. No comprehensive accessibility audit was added. Manual VoiceOver/NVDA, Firefox/Safari, physical MIDI and physical multitouch verification remain open, as do all listening/DSP/timing/harness deferrals and Phase 9B boundaries.
