# Physical QWERTY key ownership

Implemented on `fix/qwerty-key-ownership`, awaiting review. Baseline: main `c2a21c2`, including merged PRs #15 and #16. The baseline working tree was clean and the complete local gate passed with 498 tests.

## Scope and ownership

Phase 4 already introduced a partial `code → note` map in `Keyboard.tsx`. This change completes that mechanism rather than adding another note-priority queue. Initial note selection still uses the existing layout-dependent `event.key` mapping; the physical `event.code` records the actual note selected on keydown. The existing key fallback remains for synthetic/legacy events without a code.

- An already recorded physical code cannot be overwritten by either flagged auto-repeat or an unflagged duplicate keydown, even after octave/Shift changes.
- Keyup looks up and removes the recorded note before applying focus/shortcut filters. Different physical keys that map to the same pitch share the existing `keyboard:pitch` owner; it ends only after the final physical key is released.
- Keyup is captured before a focused editor/control can consume its bubbling event. Note-on remains a bubbling event with the original focus and shortcut guards.
- Escape is captured separately, so it releases QWERTY notes even with disabled synth input or text focus. It does not prevent the browser/editor's default action.
- Blur, Escape, hidden-page cleanup and the existing focus-loss poll clear the physical map before releasing its unique notes through `handleKeyRelease(note, "keyboard")`. Later stale keyups cannot end a new physical key's ownership of the same pitch.

The source-specific gate from PR #15 remains the sole note-priority authority. It and `useKeyboardHandlers` are unchanged. QWERTY cleanup releases only the keyboard source; MIDI remains held until MIDI note-off, and pointer remains held until its own pointer release. Component teardown retains the handler's existing cleanup of its local sources.

No oscillator/envelope/modulation code, MIDI handling, dependencies, CI configuration or other Phase 5/Phase 6 work changes.

## Regression coverage

33 new component cases use the actual `useEnvelopes` source-specific gate, with oscillator/envelope observers and the existing store/render helpers. Coverage includes octave up/down, Shift and punctuation changes, layout-dependent key selection, text/textarea/contenteditable/checkbox focus, typing guards, flagged/unflagged duplicate keydowns, physical aliases of one pitch, inactive releases and last-held priority, stale keyups after cleanup, fresh presses after cleanup, Escape with text focus or disabled input, preserved browser defaults, focused controls consuming events, and pointer/MIDI/QWERTY overlaps in both ownership orders.

Running this final test file against a temporary copy of main's original Keyboard reproduced 17 failures at the intended assertions; 16 already-passing cases protect existing behavior. The temporary component/test copies were removed. The corrected implementation passes all 33 cases, with no expected failures or new timing tolerances.

All 22 existing short-press cases remain. Two cases were adapted explicitly to the requested source-specific cleanup: the pointer-slide case now asserts the pointer remains held through QWERTY focus cleanup and then requires its original exact attack/release trace and inactive key state after pointer-up; the general focus-loss case now starts a QWERTY note and retains its exact attack/release assertion. No delayed handovers are reintroduced.

## Validation

The complete local quality gate passed: 531 Vitest tests across 57 files (no expected failures), ESLint, Stylelint, app/test TypeScript checks, byte-for-byte WASM/source rebuild, 37 filter runtime checks, production build, published filter source/notices validation and six production audio/offline checks.

These regressions use synthetic DOM KeyboardEvents with explicit codes, including events targeted at focused controls. MIDI overlap is exercised through the real source-specific gate, not physical hardware. No new native-browser audio, OS keyboard-layout/IME, listening or hardware validation is claimed. Those remain manual checks; this change does not alter audio scheduling or DSP.
