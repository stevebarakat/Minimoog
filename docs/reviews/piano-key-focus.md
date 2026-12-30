# Piano-key pointer focus correction

2026-12-28, separate from the read-only unused-code audit. Baseline: merged PR #43 (`8812e6c`); the relevant behavior was introduced in Phase 9A. No cleanup candidate is removed by this correction.

## Reproduction and correction

After Tab navigation, ordinary mouse/touch playing left a 3 px yellow outline on the last released white or black key in Chromium. The CSS already correctly uses `:focus-visible`; `usePianoKeyInteraction.ts` prevented the pointer-down default and then called `key.focus({ preventScroll: true })`. That forced focus could inherit keyboard-visible focus modality.

Remove those two statements and let the native button default handle pointer focus and modality. Keep the existing `:focus-visible` rule, accessible buttons, disabled state, Enter/Space activation and `touch-action: none`. Do not blur keys or introduce a separate input-modality tracker. Pointer capture, pointer-ID ownership, first-arrival/final-departure semantics, note events, scheduling and audio graph code are unchanged.

Musical styling still derives only from `activeKeys`/`isActive`, with `aria-pressed` describing the selected note. DOM focus has a separate purpose. MIDI and QWERTY do not move it. Returning to keyboard input may reveal the indicator on the already focused button; it must not follow the sounding MIDI/QWERTY note.

## Verification

- **140 tests / nine files pass**: keyboard accessibility, behavior, ownership, short presses, tracking, MIDI setup and persistent voice regressions. Three focused new cases cover native-focus admission for mouse/touch on white/sharp keys and independence of musical selection from focus.
- Application/test TypeScript and targeted ESLint pass. No full release gate or cross-browser qualification is claimed for this small correction.
- Restoring the historical two statements rejects both new pointer cases on a meaningful default-cancellation assertion. A forced-focus-only mutation rejects both on the programmatic-focus assertion. Mutations ran only in the isolated worktree and were restored.
- Trusted CDP input in Chromium **143.0.7499.4**, Vite app, actual **48 kHz** context: Tab produces a 3 px yellow indicator on a white key; mouse D4 then C♯4 and touch F4 then F♯4 leave **no outlined key after release**. Tab after mouse playing restores the 3 px indicator on a black key. Enter/Space holds/releases still work. QWERTY C4 and simulated MIDI G4 change `aria-pressed` while DOM focus stays on F♯4. Output was muted; this is interaction verification, not listening or pitch measurement.

To repeat the browser check, start with onboarding dismissed and the instrument powered on. Tab to a piano key, play/release a different white key and then a black key with the mouse, and inspect the absence of an outline after release. Tab again and check visible focus plus Enter/Space hold/release. Repeat pointer playing using touch after Tab. Finally send QWERTY and MIDI notes different from the focused key and verify focus remains stationary while note highlighting changes. The native reproduction used trusted mouse/key/touch events, not `element.click()`.

## Deferred accessibility improvement

Current DOM/tab order is **all rendered white keys first, followed by all rendered black keys**, each group in its existing order. Every enabled native key button is a Tab stop; this is not chromatic navigation. Disabled native buttons are excluded normally.

Consider a future **roving tabindex** design with one Tab entry and deliberate chromatic arrow-key navigation, after defining behavior with assistive-technology users and reconciling QWERTY/performance shortcuts. That is a separate accessibility decision, not implemented here. Keyboard rendering, current tab order and pointer/audio ownership remain unchanged. Manual VoiceOver/NVDA and physical-touch/Firefox/Safari qualification remain open.
