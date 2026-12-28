# Phase 8 — MIDI feedback and unsupported-layout lifecycle

Implemented from main `dc814c0`, merged PR #40, on 2026-12-27. Phase 7 is formally complete following independent approval; its merged baseline is 1,307 application tests / 76 files, 179 DSP/runtime checks and ten audio/offline checks. **PHASE 8 — COMPLETE** following independent approval and merged PR #41 (`f76271a`).

## Closure and independent review attribution

The maintainer supplied the independent review/approval of implementation **`5126130`** and its subsequent merge as PR #41. This is maintainer-supplied review evidence; no raw independent review report, measurements or scripts were provided for this closure. The test counts, native results and mutation files below remain repository-retained implementation evidence, not newly attributed independent measurements. Phase 9A addresses the remaining status placement/retry interaction polish separately. Manual release qualification remains open.

## Inspection and remaining defects

| Original finding | Current implementation and action |
| --- | --- |
| Disconnected MIDI IDs/handlers | Superseded by Phase 5. `useMidiDeviceSetup` owns registrations by actual input object, detaches only its own callbacks, retires same-ID replacements, releases disconnect ownership, and ignores retired permission results and retained handlers. Existing tests cover cleanup, replacement, remount and disable. Preserve this machinery. |
| Note ownership and power | Phase 5 already supplies one generation-scoped held-owner ledger, readiness retention, channel/device panic and disconnect, and explicit powered-off admission distinct from browser suspension. Preserve these contracts. |
| MIDI status/errors/retry | Actionable: `useAudio` discarded the adapter's return state; there was no connected-input count, and pending requests reported retrying false. Publish the count from the existing registrations, expose the existing error/reset operation, and show pending/unsupported/connected/error feedback. No additional access listener or ownership mechanism. |
| Unsupported cold startup | Reproduced in the historical component: rendering no instrument did not disable its first-interaction/onboarding initialization paths. Gate these paths and the actual initialize/resume entry points with the same ≤760 px media query. The raw media check covers the existing media hook's debounce interval. |
| Supported → unsupported | Hiding the keyboard alone did not retire every owner or suspend the engine. Release all owners through the existing ledger, then use the existing explicit power-off path to suspend the context. |
| Pending initialization | An asynchronous worklet load could finish after hiding. Recheck width before publishing the context; explicitly suspend it and publish actual readiness. No new lifecycle state machine, graph owner or timer. |

No broader MIDI cleanup was necessary. The PR #25 maintenance item remains a separate non-blocking task; this work does not claim to close all its suggested test/architecture observations.

## Behavior and ownership policy

At 760 px or narrower, the original mobile message remains and the synthesizer interface is hidden. A first click or onboarding-completed event cannot allocate an AudioContext; MIDI access is not requested. A stale power-on request cannot resume a retained graph. At 761 px and wider, the existing desktop/tablet interface and initialization paths work normally.

When an operating instrument becomes hidden, `releaseAllNotes` clears only the current generation's entries in the existing `useEnvelopes` ledger, releases its shared contour, silences its VCA and clears the owned-note publication. It does not add a collection or change admission/handback semantics for normal input. MIDI's existing disabled-adapter cleanup detaches subscriptions; keyboard unmount retains its existing pointer/QWERTY cleanup. Late releases and retired MIDI callbacks cannot hand back notes discarded on hiding.

The existing `useInstrumentPower.suspend` path records explicit off intent, suspends the same context and preserves the persistent graph. Returning to a supported width leaves power off; the user turns it on normally. The same context and three oscillators are reused, and discarded notes are not replayed. This is an intentional safety policy for layout hiding, separate from the existing ordinary power-off held-note preservation contract. A later new MIDI connection may update feedback, but cannot start audio by itself.

No microphone activation or permission flow is added. External input retains its existing consent, routing and suspension/teardown semantics. Context replacement, ordinary power transitions, browser suspension and normal MIDI ownership remain covered by existing tests. Suspend/resume errors continue through the existing power lifecycle handling; the correction does not promise browser APIs cannot fail.

Status is in normal document flow above the instrument, with a live status span and separate keyboard-accessible retry button. Retry requests use the current adapter's existing reset operation; pending, error and unsupported states do not create extra subscribers. Counts describe connected input registrations, not proof of physical-device functionality.

## Verification

- Application and UI tests: **1,312 passing / 76 files**, no expected failures. Added focused assertions cover pending/count/disconnect feedback, hide/release/suspend/return, clearing mixed MIDI/pointer/QWERTY ownership without handback, and unsupported initialization/resume entry points. The existing power-audit media-query fixture now supplies an explicit supported query result instead of an undefined mock result.
- Complete gate: ESLint, CSS lint, application/test TypeScript, application tests, production build, pinned WASM source/build reproducibility, **179 DSP/runtime checks**, corresponding-source/license distribution validation and **ten audio/offline checks**. No DSP code, WASM bytes, static baselines or audio asset contracts changed.
- `scripts/phase8-lifecycle.check.mjs`: production Chromium 143.0.7499.4, actual AudioContexts at **44.1/48/96 kHz**. Six retained cases cover the 760/761 boundary, unsupported cold clicks/onboarding, held MIDI retirement, rejected stale callback, suspension/no replay, same-context three-oscillator reuse, new MIDI operation, disconnect count, trusted pointer retry, observable pending feedback, and initialization deliberately held across a resize. Filter readiness verifies the production graph loaded. Output is muted by instrumentation. This is real browser lifecycle verification with simulated MIDI, not physical MIDI or listening verification.
- Existing `scripts/midi-readiness.check.mjs`: **24 production-app scenarios passed** (held/released readiness, pending filter, OSC3, disconnect, orphan callbacks, publication and explicit power policy at each actual 44.1/48/96 kHz rate). Rendered pitch, silence, note publication and graph lifetime assertions retain existing tolerances. [Retained MIDI/audio results](phase-8-midi-native.json). Reproduce with `VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/midi-readiness.check.mjs /tmp/phase8-midi.json --rate=44100 --rate=48000 --rate=96000`.
- Historical/targeted tests run in an isolated archive of the base plus candidate files. They require assertion failures, not build/import failures. [Retained mutation results](phase-8-lifecycle-mutations.json) cover historical hidden-engine/MIDI-feedback behavior and omitted release, retained held owners, absent pending/count feedback, and removed initialization/resume guards. Reproduce with `node scripts/phase8-lifecycle-mutations.mjs /tmp/phase8-mutations.json`.
- A repeated native run exposed a harness observation race: a request callback existed before React committed its status text. The harness now waits for the observable pending/connected status instead of sampling it immediately after callback installation; no production timing or numeric tolerance changed.
- [Retained native lifecycle results](phase-8-lifecycle-native.json). Reproduce against a production preview with `VOICE_BROWSER_URL=http://127.0.0.1:9271 VOICE_APP_URL=http://127.0.0.1:5214 node scripts/phase8-lifecycle.check.mjs /tmp/phase8-native.json` using a debugging-enabled Chromium.

## Remaining release work

Physical MIDI permission/device behavior, Firefox/Safari, microphone hardware, manual listening, custom LO verification and VoiceOver/NVDA remain outstanding. Native MIDI is simulated; these checks do not establish acoustic quality. The existing shared-event timestamp defect, filter capture intermittence, recorder/readiness harness work, deferred DSP/sonic work and Phase 9 tasks remain unchanged. There is no mobile synthesizer interface, performance optimization, DSP or oscillator scheduling change in this PR.
