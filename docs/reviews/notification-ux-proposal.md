# Floating notification UX proposal

2026-12-28. **Approved with refinements; verified local checkpoint `2bfc095` committed, unpushed. Quiet offline-success checkpoint `460362b` is also committed locally. The approved compact-card/detail-dialog redesign remains uncommitted for maintainer review.** Separate from the approved dead-code cleanup, the maintainer's formatting changes and the piano-focus correction. CountdownToast remains approved for removal; this design does not use it.

## Recommendation

Extend the existing Toast context/provider into one upper-right floating stack. Retain Radix Toast and Dialog, existing source callbacks and existing application state. Replace the single-toast presentation state with a small provider-local collection of notification records. Do not add a dependency, Zustand slice, persisted notification store or second MIDI/audio/offline controller.

Cards have a topic icon, concise title, single-line summary and separate Close button, at a uniform 80 px height. The card body is a keyboard-accessible button that opens a named Radix detail dialog with the complete message and contextual action. There are no inline Details or contextual-action buttons; a dialog is opened only by an explicit user action. All floating cards disappear after **five seconds of visible, unpaused time**. Unresolved errors, recovery actions and updates remain available through the bell; expired routine successes are removed entirely. No countdown. Normal MIDI status and zero devices do not leave a permanent card.

A small, fixed **bell icon** with an accessible Notifications name and count badge (absent at zero count) reopens dismissed but still-relevant actions. This is necessary to retain MIDI Retry, shared-link recovery and available-update access after dismissing their cards. It opens the same stack, not a second inbox/modal or notification history system. It has a stable hit area and accessible name/count; no normal MIDI count appears beside the instrument.

The stack uses the available viewport height and scrolls only for genuine overflow. These later maintainer-approved timing/layout refinements supersede references below to persistent floating cards: persistence now means bell retention, not an indefinitely visible card.

## Inspection: existing behavior

| Area / source | Current implementation | Proposed boundary |
| --- | --- | --- |
| `Toast/ToastProvider.tsx`, `hooks/useToast.ts`, `Toast.module.css` | One message replaces the previous message; 10 ms close/reopen timer; six-second expiry for every variant; upper-left viewport; no actions/details/stack/deduplication. | Extend this owner. Remove reopen timing workaround as part of keyed records; retain compatibility for existing `showToast({title, description, variant})` callers. |
| `Toolbar/components/MidiStatus.tsx` | Always renders pending/unsupported/connected/zero-device text in the toolbar. After an error, Retry remains mounted through pending and success, with `aria-disabled` admission guard. | Replace its visible status with an adapter into Toast. Preserve the same `resetMidiState` callback, duplicate-pending guard and stable action node. |
| `Minimoog.tsx` / `useURLSync.ts` | In-flow shared-link notice, recovery button and storage/history warnings. Available even at unsupported widths. | Move presentation only; use the existing decoded status/warnings/callback. Do not decode/apply patches in Toast or change history markers. |
| `Minimoog.tsx` / `useAudioNodeCreation.ts` | In-flow nonfatal engine alert combines filter/effects error strings. Lower layers own fallback and context cancellation. `useAudioContext.ts` separately emits Audio Error toasts. | Publish source-keyed audio notifications; retain fallback, aggregate error state and existing initialization. Do not invent an engine Retry that reconstructs the graph. |
| `OfflineStatus.tsx` / `utils/serviceWorker.ts` | Bottom-right persistent offline-ready/update card. Module-scoped registration/readiness/callbacks survive StrictMode remounts. Update acceptance can reload all controlled windows. Setup rejection is currently console-only. | Keep registration and activation ownership. Publish confirmed offline-ready once, available update persistently, and an existing registration rejection as a setup warning. Presentation dismissal must never activate a worker. |
| `ErrorBoundary.tsx` | Fatal crash fallback with targeted settings reset and partial-reset feedback. | **Retain the full fatal fallback.** A toast cannot substitute for an unusable application/reset interface. This is not an ordinary status banner. |
| Onboarding tooltip/navigation | Radix modal with title/description, heading focus on open and every step, explicit opener/power-label restoration. | Focus Next initially and on step changes; Get Started on the final step. Preserve the dialog and completion lifecycle. |

## Presentation and access

- Fixed upper-right viewport, approximately 16 px plus safe-area insets from the edges, maximum card width about 360 px, bounded to the available viewport width. No padding/margins reserved in instrument flow, no backdrop, and no layout displacement when records appear/disappear.
- Compact, opaque cards using the existing visual language: readable 14–16 px text, restrained severity accent, subtle border/shadow. No replacement instrument styling, elaborate phone animation or new UI framework. Honor reduced motion.
- Maintain arrival order to avoid moving a focused card when another event arrives. Bound stack height to about half the viewport with scrolling; do not silently evict unresolved actions to enforce a card count. Deduplication bounds stateful topics, and timed routine messages expire. No permanent log of dismissed routine events.
- The viewport's empty area passes pointer events through; only cards and explicit controls receive input. Controls remain comfortably sized (44 px target), with visible keyboard focus. Validate the GitHub ribbon/toolbar corner and short-height layouts; an overlay is not a promise that controls underneath it remain clickable.
- Approved performance policy: defer **new routine card appearances** while the existing selected-note state is non-null. Read that state only as a presentation hint; do not create another held-note collection or change note state. Keep queued records current and deduplicated; start success timers when actually shown. Explicit opening of Notifications still works during a held note. Existing focused cards remain stable. Persistent/actionable errors bypass held-note deferral. The actual onboarding modal still defers presentation to preserve modal access.
- Host the floating access control with the provider at App level, not inside the toolbar/instrument that disappears at ≤760 px. Shared-link recovery stays available with the existing unsupported-layout message; this does not introduce a mobile instrument.

## Notification lifecycle

Use a stable, source-supplied key for long-lived conditions (`midi-access`, `midi-connectivity`, `shared-link`, `audio-context`, `engine`, `offline-ready`, `app-update`). Upsert by key. Compare semantic content/status, not callback identity or React render count. Retain the latest callback for actions without remounting their buttons.

| Transition | Rule |
| --- | --- |
| New meaningful event/condition | Create one record and announce once when presented. Background events cannot focus/open the stack on the user's behalf. |
| Identical repeat / StrictMode replay / callback refresh | No duplicate, extra announcement, close/reopen or timer restart. |
| Pending retry / changed error | Update the existing card in place. Keep its action element and expanded state; expose busy state. Pending actions remain focusable with `aria-disabled` plus a real invocation guard. |
| Routine success | Five-visible-second expiry; pause on hover, focus, window/document inactivity and fully scrolled-out cards. Remove the record after expiry. Never remove a focused button because the operation just succeeded. |
| Actionable failure / update / recovery | Five-visible-second card expiry, with the same pauses. Keep the unresolved record/action accessible through the bell. Hiding never resolves the condition, cancels an operation, changes permission or resets settings. |
| Dismissed ongoing condition | Keep its current action/details reachable through Notifications. Identical renders do not reopen it. A genuinely changed failure/retry outcome can notify again; cosmetic connected-count changes cannot repeatedly reopen an access error. |
| Condition resolves | Clear its outstanding status. A brief success may replace the card; if focus is inside, retain the keyed controls until focus leaves or explicit dismissal. |
| Source lifetime ends | Retire its actions/condition; do not invoke retained callbacks against a retired engine/MIDI owner. Keep a focused resolved shell until safe removal, with stale actions guarded/inert. |
| Page reload | Reconstruct current conditions from existing owners. No notification localStorage/history record. Source lifecycle remains authoritative. |

`showToast` can gain optional key/topic/summary/details/lifetime/action fields; legacy description remains accepted. Add keyed dismissal/resolution to the same context. Existing generic callers need only narrow options updates, not a rewrite. Provider records contain presentation metadata and latest UI callbacks, never patch copies, MIDI notes, audio nodes or worker ownership.

### Source-specific policy

| Topic | Notify / persistence | Actions and preserved semantics |
| --- | --- | --- |
| Normal MIDI | Initial permission-pending and stable connected/zero-device states are quiet. A real connection/disconnection transition can produce one brief informational card; successful explicit Retry can produce a brief confirmation. | Zero devices alone is not an error or persistent notification. Do not add retries, permission requests or disconnect cleanup in Toast. |
| MIDI unsupported | At most one brief informational notice per source lifetime; no useless Retry. | Keep ordinary synthesizer use available. |
| MIDI access denied/failure | Persistent dismissible error, short visible summary plus permission instructions in Details. | Retry calls the **current existing `resetMidiState`**, exactly as today, only once while pending. Do not promise browser-blocked permission can be granted by Retry. Keep the same button through pending/error/success. |
| Valid shared link | Brief “Shared patch” card; details distinguish the original URL patch from separately saved/current edits. Record remains reopenable while the link is relevant. | Open without this link calls the existing callback unchanged. Save Settings continues serializing current settings. Dismiss does not mark/apply/remove a URL. |
| Unsupported shared link / storage or history warning | Persistent dismissible warning. Essential text is visible in the summary, e.g. “No settings from this link were applied” or “Edits may not survive reload”; do not bury that in Details. | Preserve current-patch recovery, URL identity, consumed-entry behavior, denied-storage limitations and existing storage contents. Recovery is available before audio initialization and on unsupported layouts. |
| Audio initialization / engine fallback | Persistent dismissible error with current fallback explanation; use stable keys to suppress repeated renders and duplicate publications of the same condition. | Preserve existing power/consent/fallback behavior. Reload may be offered explicitly where the current message already recommends it; do not restart the engine automatically or add a DSP retry path. Distinct filter/delay/reverb failures remain readable in the existing aggregate details. |
| Successful offline preparation/status or update completion | Silent: no floating card or bell record, even for repeated confirmed acknowledgements. | Keep the existing acknowledgement/registration/cache/update lifecycle unchanged. Preserve actionable updates and meaningful setup failures. |
| Offline setup failure | One persistent dismissible warning from the existing registration rejection, without a new retry loop. | Do not purge caches, claim every existing offline release is unusable, or affect online audio. Explain that offline setup could not be confirmed/completed. |
| Update ready | Persistent dismissible card, reopenable from Notifications. Keep “Reload updates all open Minimoog windows” visible before acceptance. | Only the existing explicit Update and reload action invokes activation. Dismiss, expiry, opening Details and closing notifications cannot activate, reload, force an update or lose the waiting action. |
| Existing clipboard/preset/microphone feedback | Route through the same presentation. Success is brief; actionable errors persist. | Preserve current export/clipboard behavior, microphone-off-on-failure and consent. No notification appearance requests microphone access. |

## Accessibility and musical input

No autofocus, modal behavior or new keyboard capture when a notification arrives, expands automatically (it should not), updates or resolves. The existing musical event handlers and captured note releases stay mounted. No blanket propagation suppression, note cleanup, power change or instrument remount accompanies a notification.

Use the installed Radix Toast's announcement/pause primitives; routine/background notifications use polite sensitivity. Reserve assertive announcements for a meaningful audio failure, not every status or device-count change. Remove the old announcement regions when migrating their presentation, so the same event is not spoken twice. [Radix Toast documentation](https://www.radix-ui.com/primitives/docs/components/toast).

Two installed-library details need explicit tests: the built-in announcement is mounted for an opening toast rather than every keyed content update, and `Toast.Action` normally closes the toast. For persistent Retry, use the public click event to prevent automatic close (verified against the installed primitive's event composition), retain its alternate-action description, and update pending/error announcements through a small **update-only** status region. Do not close/remount the whole card to announce a retry or put interactive controls in the live message. Do not rely on undocumented Radix DOM attributes. An implementation must demonstrate one announcement per semantic update rather than assuming rerendering is sufficient.

Details uses an ordinary disclosure button with `aria-expanded`/`aria-controls`, exposing structured plain text and contextual buttons. The approved detail dialog now replaces inline details. It pauses floating-card timers without resetting their remaining budgets; focus/hover pauses remain. Dialog Close/Escape restores card focus, falling back to the bell or previous control when necessary. The provider stores only the selected record ID, not a second notification snapshot. Dismiss is named by topic. Timed messages cannot disappear while focus is inside; explicit dismissal from within the stack moves focus to a remaining appropriate notification control or the Notifications opener. If focus is on the instrument, do not move it on automatic dismissal. Keep a keyboard route to Notifications (the existing Radix viewport access may remain) and never invent a musical-key shortcut. Alerts should not take focus or disappear too quickly; see the [WAI-ARIA alert pattern](https://www.w3.org/WAI/ARIA/apg/patterns/alert/).

Determine whether onboarding is required **before the first notification presentation**, then queue events without mounting cards or starting their timers. App owns the existing onboarding hook once and passes that same first-render visibility decision to the provider and dialog. Initial visibility comes from the validated welcome-tour preference; the former delayed opening is removed. The mounted-tooltip pause additionally preserves modal containment. Reveal queued cards only after dismissal, subject to held-note deferral. Disabled onboarding and unsupported layouts permit normal notifications. Do not use the persisted `onboardingVisible` flag alone, a concealment delay, CSS transitions or z-index changes. No new global modal manager is needed.

## Onboarding focus correction

Give `OnboardingNavigation` an explicit ref to the primary Next/Get Started button. `OnboardingTooltip` uses it for open autofocus and the existing step-change focus effect. Focus Next on initial/intermediate steps and Get Started on the last; ordinary rerenders do not reset focus. Prev/progress/close controls remain reachable in their existing order.

Retain `Dialog.Title`/`Dialog.Description` naming, modal Tab/Shift-Tab containment, Escape, original-opener restoration or supported-layout power-label fallback, and unsupported-layout gating. A heading need not receive focus for its text to name the dialog. Primary-action focus is suitable for this short, non-destructive tour; long structured dialog content can require a different choice. [WAI-ARIA dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

Completion stays synchronous inside the trusted Get Started/close gesture, with the existing callback/event. Do not await a notification, animation or timer before audio initialization. Escape alone still does not guarantee browser user activation. Update tests/harness readiness expectations from focused heading to usable primary button; retain animation-stability waits and existing focus restoration checks.

## Affected files and implementation scope

| Files | Narrow work |
| --- | --- |
| `Toast/ToastProvider.tsx`, `Toast/hooks/useToast.ts`, `Toast/Toast.module.css` | Keyed provider-local stack, lifetime/dedup/disclosure/actions and fixed Notifications access. Small presentation components may live in this existing directory. |
| `Toolbar/components/MidiStatus.tsx`, its CSS/tests | Adapt current MIDI status transitions into notification records; retire only replaced status presentation. No MIDI registration/ownership changes. |
| `Minimoog/Minimoog.tsx`, its CSS | Replace only shared-link and engine banner JSX with notification adapters; keep source hooks mounted and recovery available at unsupported widths. |
| `App.tsx`, `Toolbar.tsx` | Remove now-unused MIDI portal slot/ref plumbing; keep providers and lifecycle owners in their current scope. Floating access is independent of the instrument toolbar. |
| `OfflineStatus.tsx`, its CSS | Keep its existing module-scoped registration owner/callbacks; replace banner rendering with notifications. Do not rewrite `utils/serviceWorker.ts` or `public/sw.js`. |
| Existing `useToast` callers | Add stable keys/persistence where needed, preserving current operations. Do not implement a general event bus. |
| `OnboardingTooltip.tsx`, `OnboardingNavigation.tsx` | Primary-action ref/focus and actual-modal presentation pause only. |
| Existing component/native tests and focused documentation | Replace banner-location assertions, add lifecycle/interaction regressions and record measured limits. |

No CountdownToast restoration, notification dependency, full history/search/settings UI, browser push notifications, OS permission prompts, mobile instrument, sonic/DSP changes, MIDI policy changes, settings migration, worker activation change or unrelated cleanup. Fatal reset fallback and manual release qualification remain.

## Verification before a later implementation PR

1. Provider tests: concurrent topics, semantic deduplication/StrictMode replay, expiry and each pause reason, persistent errors, dismiss/reopen without replaying operations, details/overflow, callback freshness, owner retirement, stable focused Retry and source-resolution behavior.
2. Adapter tests: quiet initial/stable MIDI/zero devices; connection transitions and denied/failed/pending/successful Retry; each shared-link warning and consumed-link recovery; engine fallback; confirmed offline readiness, registration rejection and update acceptance only from its action. Keep existing URL/MIDI/audio/worker regression suites.
3. Accessibility tests: one announcement per event/update, controls outside live messages, notification appearance leaves focused/held piano or wheel input alone, default keys remain musical, explicit dismissal/restoration, reduced motion, modal deferral and primary-action onboarding focus/containment/restoration. Manual VoiceOver/NVDA remains required.
4. Trusted production-browser checks at the established viewport matrix: 1440×789, 1366×768, 1280×720, 1024×768, 800×600, 1920×1080 and 390×844. Measure unchanged instrument geometry, real pointer hit targets, overflow/corner overlap, forward Tab/Enter/Space, controls during Retry, unsupported-layout recovery and appearance during held notes/captured gestures. Do not use `element.click()` as clickability evidence.
5. Native production lifecycle checks at actual 44.1/48/96 kHz, plus current/legacy worker installation/upgrade/offline checks. Verify update dismissal cannot reload and explicit acceptance retains multi-window behavior. Run the complete quality gate. Keep listening, physical MIDI/touch, Firefox/Safari and assistive-technology qualification separate from automation.

## Approval and implementation status

The maintainer approved this design with refinements: defer routine events during held notes while showing actionable errors; keep the control minimal with no history/inbox; retain shared-patch information and recovery after automatic dismissal; preserve intentional offline support, activation consent and multi-window behavior; focus the onboarding primary action. Implementation is on `feat/floating-notifications`, separate from cleanup and the existing formatting/piano-focus work. The maintainer authorized local checkpoint `2bfc095`; its quiet-offline-success follow-up is committed as `460362b`. The subsequent compact-card/detail-dialog redesign remains uncommitted. No push or PR is authorized.

See [implementation evidence and manual browser checklist](notification-ux-implementation.md). The current implementation uses a provider-local notification list, a bell/count hidden at zero, and a stack bounded only by available viewport space. App gates first presentation from its single onboarding hook, before the dialog has mounted. A single card UI timer provides all approved pause conditions without remounting actions; Radix provides keyboard navigation, live announcements and explicit close/action semantics. There is no notification persistence, full inbox, new dependency or new domain lifecycle owner.

The later approved offline refinement suppresses routine successful preparation/status and post-update completion feedback entirely, including bell records. Actionable updates and existing meaningful failure feedback remain. This supersedes earlier readiness-success presentation guidance; service-worker internals and explicit activation consent are unchanged.

The maintainer approved the compact-card/detail-dialog redesign after checkpoint `460362b`: fixed-height icon/title/one-line-summary cards, separate Close, explicit card-to-dialog opening, full messages/contextual actions only in a Radix dialog, Escape/focus restoration and unchanged quiet/retained/timer/worker policies. This supersedes earlier inline disclosure/action guidance. No new dependency or state store is introduced.
