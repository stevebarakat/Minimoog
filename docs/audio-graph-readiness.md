# Audio graph readiness

Phase 4 is implemented on `fix/audio-graph-readiness` and ready for review. The two final-review defects are fixed; their focused recheck passed at signal level in Chromium (see [Instrumented Chromium recheck](#instrumented-chromium-recheck-2026-12-25)). The maintainer has accepted the phase as complete. Checks that were not run are listed under [Carried forward](#carried-forward).

## Startup and failures

Core, filter and effects nodes are published through React state, tied to their AudioContext. Node arrival reruns the output wiring and parameter effects without waiting for a note or another control interaction. The loudness VCA still starts closed.

Once the AudioContext reaches the graph hooks, the mixer initially connects through the VCA to the dry output. Delay and reverb load independently. A slow or failed impulse response does not prevent delay or dry sound, and a slow delay module does not prevent reverb. Effect setup aborts on cleanup and ignores late module/decode results. The output chain disconnects on teardown.

The filter singleton shares one initialization promise per current AudioContext. The optimized worklet sends `filter-ready` after WASM initialization and `filter-error` on failure. The singleton publishes a filter only after acknowledgement, rejects failures and times out if initialization takes more than 15 seconds after the assets have downloaded. Downloads have no time limit: dry sound plays while they continue, and a request that never finishes shows no warning. A context change or explicit disposal cancels setup and closes any created worklet port. Worklet cleanup also prevents late WASM initialization from resurrecting the processor.

Publishing the initialized filter reruns the existing parameter effect, applying the current resonance and cutoff (including edits made during loading). Cutoff ownership while filter modulation is enabled remains Phase 6 work.

Initialization and runtime processor failures appear in an accessible engine alert. A failed filter uses the direct mixer-to-VCA path; failed reverb leaves the other paths available; a failed custom-delay load falls back to the existing basic native delay. A runtime delay processor failure disconnects that branch. Reload the app to retry failed engine setup. The singleton can retry a subsequent acquisition after a failure.

## Automated verification

Local checks passed: **442 unit/UI tests across 52 files**, **37 filter runtime/source checks**, **6 production audio/offline checks**, production build, application/test type checks, ESLint, Stylelint and published filter source/notices validation.

The regression tests exercise graph wiring and settings without forced UI rerenders, slow modules and impulse responses, impulse download/decode failures, native-delay fallback, filter and delay processor errors, disposal, StrictMode, and AudioContext replacement. Singleton tests cover acknowledgement, shared initialization, worklet/WASM fetch failures, integrity errors, timeout and retry. The Minimoog component test checks the visible engine alert. Real optimized-worklet tests verify acknowledgement, failure reporting and cleanup during initialization.

The application/test type checks, lint, build, existing audio/offline checks and published filter source/notices validation remain the release gates. The C/WASM implementation and its audio baseline are unchanged. The separate configuration type-check errors remain the open Phase 1 item.

## Final code review

Review on 2026-12-25 reproduced two defects with three diagnostic assertions that the previously passing 401-test suite did not cover. Both are now fixed locally, with 13 permanent regression cases added to `useAudioNodes.test.ts`. Eleven of the 13 new cases failed before the fixes; all pass afterward. The full suite now passes 414 tests across 50 files.

1. **Fixed: fully wet reverb silenced the dry fallback.** The mix calculation now receives the actual convolver node and keeps dry gain at unity and the reverb send at zero until that node is ready. Once ready, the stored mix is applied automatically. Download/decode failure retains the audible fallback without changing the saved mix. Tests cover pending, ready and failed fully wet patches with delay off.
2. **Fixed: released notes could replay stale filter-envelope attacks.** Release clears a pending attack even while the filter node is absent. Pending notes are scoped to their AudioContext; a still-held note is replayed once on readiness in either modulation mode. Scheduled attacks are cancelled on release, retrigger, processor/context replacement, mode changes and unmount. Tests cover early release, held notes, delayed release, retrigger and cleanup. The existing 200 ms modulation delay remains; removing that delay is still a Phase 5 task.

These two review findings are resolved in the local implementation. Their focused browser recheck passed at signal level in Chromium; the maintainer later confirmed the dry fallback by listening. The later voice/DSP refactors remain separate work.

## Browser verification results

**Accepted by the maintainer on 2026-12-25, with the gaps listed under [Carried forward](#carried-forward).** Browser versions and individual run logs were not supplied. The table records the first pass; later results follow it.

| Browser / build           | Observed                                                                        | Verification limit                                                          |
| ------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Chrome                    | Filter and reverb request-block warnings, timeout, and reload recovery observed | Audible output, DSP behavior and silence checks remain open                 |
| Production build / Chrome | Build passed; offline reload served versioned filter assets from the worker     | A changed-build update/reload flow has not yet been verified for phase 4    |
| Firefox                   | Saved patch loaded; first key clicked; no filter/reverb warning                 | Clicking a key and absence of warnings do not establish audible correctness |
| Safari                    | Saved patch loaded; first key clicked; no filter/reverb warning                 | Audible output, effects and silence still need verification                 |

Additional observations: Firefox showed a WebMIDI permission error; Safari reported WebMIDI unsupported; a meta-CSP warning was observed (browser not specified). These observations are recorded for MIDI lifecycle/status and CSP triage in Phases 8 and 9. Their causes have not been established, and they are not marked resolved.

### Effects/Aux master-switch regression

Manual testing found that toggling the Output panel's master effects rocker overwrote both individual effect switches. The implementation now uses an independent persisted `effectsEnabled` flag to gate the combined wet output; each effect keeps its own settings. Master bypass restores unity dry gain. Older saved settings, presets and shared links without the flag default to enabled master output. Automated regression checks cover all four effect-switch combinations, edits while bypassed, gain restoration and data round-trips. The maintainer confirmed that the originally reported case now works in a browser: one effect stays off while the master is cycled. Browser/version were not specified in that confirmation. The broader combinations, edits while bypassed and persistence checks below remain open; see [Aux Output (Effects)](aux-output.md).

### Chrome follow-up (2026-12-25)

On the :4175 preview, the user reported that the Atmospheric Pad note sounded right and became silent after its tail. On :5174, a slow-start power-off/restart while the filter WASM was pending produced no user-reported noise or doubled note. Suspend/resume and additional cycles remain open.

Aux checks had user-reported dry/wet behavior for all four Delay/Reverb combinations; the delay-only feedback was an overall "worked correctly" rather than an explicit note-order or noise report. A Delay switch edit while bypassed took effect after restoring Aux. A :5174 shared link serialized Aux off with both effects on; after loading it and toggling Aux once, reserialization showed Aux on and both effects still enabled. The user said it worked. Gain restoration and saved-preset persistence are not independently verified.

A changed test build installed a waiting worker and visibly reloaded one window after acceptance. The user reported the offline note sounded right; audio assets came from the service worker, while analytics failed offline. After restoring and rebuilding the clean source, the next update visibly reloaded both open windows.

The isolated delayed-delay test is inconclusive: Chrome request conditions reported zero affected, and the delay module returned in 3–4 ms. Reverb loaded normally, but not under a verified delay-only throttle. The instrumented recheck below repeats this with a server-side hold.

Further :4175 power cycles were reported to work. DevTools showed the AudioContext suspended on power-off and running on power-on; the user reported normal sound without noise or doubling after that resume. An independently induced browser/OS interruption remains untested.

On :5174, blocking impulse-response.wav produced the reverb-failure message; delay-processor.js returned 200. After enabling the effects master, the user reported hearing delay. The earlier no-delay report was made with the master off at inspection. Noise and exact quality were not explicitly reported.

On :5174, local settings retained effects_enabled=false, effects_volume=6, delay_enabled=true and reverb_enabled=true after navigating to the bare URL. In Safari :4175, the user reported the Atmospheric Pad sounded right and became silent after its tail; they manually played keys before answering, and the immediate key highlight was not captured. Detailed filter/effect accuracy remains unmeasured. In Firefox :4175, the user likewise reported the note sounded right and became silent after its tail; a tab audio indicator appeared, but the immediate key highlight was not captured.

### Instrumented Chromium recheck (2026-12-25)

**Setup.** Chrome for Testing 143.0.7499.4, headless and muted, driven with real pointer/keyboard input events. Each case used a fresh browser profile. A temporary Vite development server served the current working tree and could hold or 404 one audio file at a time, logging each request and response. HTTP caching was disabled and external hosts were blocked. Temporary taps recorded sample levels on the live graph, and messages to the filter worklet were logged.

"Output" below is the RMS of the signal entering the AudioContext destination. It shows that signal was present or absent; nobody listened to it. Each case ran once unless stated otherwise.

**100% reverb mix, delay off**

| Impulse response | Requests | Dry gain | Output at rest | Output, C4 held | Output after release |
| --- | --- | --- | --- | --- | --- |
| Held (loading) | IR requested, no response until released about 6 s later | 1 | 0 | 0.112 | 0 |
| Missing | IR returned 404; reverb alert shown | 1 | 0 | 0.112 | 0 |
| Arrived after the hold | IR 200 | 0 | not measured | 0.021, all from the wet path | 0.009 tail, 0 about 6 s later |

The effects output was 0 in the first two rows, so that signal was entirely dry. Saved reverb stayed enabled at mix 10. With a note held while the IR arrived, dry signal faded out and wet signal took over without a level spike. While no convolver is connected, `reverbMixGain.gain.value` reads 1 although 0 is scheduled; that branch has no destination, so it carries no signal. At this patch the fully wet level is about 15 dB below the dry level; whether that is intended was not assessed.

**Note released before the filter is ready.** The patch used noise only, contour 10 and a 1 s filter attack, so an attack is visible as a rising filter output even with the VCA closed.

| Case | Attack messages | Filter output after readiness |
| --- | --- | --- |
| WASM held, modulation off, released early | 0 in 3.2 s | Flat, about 0.23 |
| Worklet script held, modulation off, released early | 0 in 3.2 s | Flat, about 0.23 |
| WASM held, modulation on, released early | 0 in 3.2 s | Flat, about 0.23 |
| WASM held, modulation on, released 44 ms after readiness | 0 in 1.5 s; release only | Not measured |
| Control: note still held at readiness, modulation off / on | 1 / 1 | Rises to about 0.54 |
| Control: later note in each early-release case | 1 each | Rises to about 0.54 |

In the first three cases the VCA was open and output was present before readiness, and output was 0 for 3 s afterward.

**Only the delay module held.** The delay request stayed unanswered for about 5.6 s. During that time the IR and filter files returned 200, the 3.20 s convolver was connected and no delay node existed. A note produced effects output of 0.049, then a 0.020 reverb tail after release. When the delay was released it connected, and a short note produced repeats about 0.4 s apart. No alert or page error appeared.

**Aux volume and bypass.** With a note held on the computer keyboard, all four delay/reverb combinations were cycled on, off and on. Off gave effects gain 0, dry gain 1 and effects output 0 while the dry note continued. On restored effects gain 0.36 (volume 6) and the previous dry gain and output level. The individual switches did not change. Dragging the volume from 6 to 4 while bypassed kept the gain at 0; switching Aux on then gave 0.16, matching (4/10)².

**Persistence.** Aux on and Aux off, volume 4 and all delay/reverb settings survived a reload to the bare URL, and the graph matched after power-on. Save Preset with Aux off exported `enabled: false`, volume 4 and both effects. Clipboard writes were captured in the page, so the system clipboard was not used. Save Preset only exports source text, so that text was added to the preset list served by the temporary server, not to the repository. Selecting it from the Presets menu in a clean profile reproduced every saved setting; it survived another reload, and switching Aux on gave 0.16.

**New finding, since fixed: very short clicks left a note sounding.** A mouse press on a key released within about 13 ms left the VCA open (6 of 6 presses measured at 2–13 ms); 29 of 29 presses of 19 ms or longer released correctly. After one such click the output was still 0.113 four seconds later, with the key shown as pressed. The cause was the 5 ms delay before the attack in `useKeyboardHandlers.ts`, which let the release run first. The bug predates this branch.

**Short-press fix.** A release that arrives before its attack is now remembered: the note sounds for about 15 ms and then ends. The same handling covers the 10 ms retrigger used when one of two held keys is released, and a pending note no longer starts after focus is lost or Escape is pressed. `Keyboard.shortPress.test.tsx` adds eight cases; six failed before the fix. Original and fixed code were then compared in Chromium with an audio-thread level meter, 88 presses each: mouse presses of 1–89 ms, instant computer-key taps, two keys released together and jumps from a held key to the Aux rocker. Every press sounded in both. The original left 41 notes sounding; the fixed code left none.

In the first pass, moving the pointer straight from a held key to the Aux rocker also left the note on in 5 of 8 trials until the pointer was released over the key. In the comparison, which released the pointer on the rocker, neither version did this, so the fix is not shown to cover that path.

**Limits.** This pass did not cover listening, audio hardware, Firefox, Safari, installed Chrome, the production build or a shared link saved with Aux off. The follow-up below covers the last two.

### Instrumented Chromium follow-up (2026-12-25)

Same browser and method as above: signal levels, not listening, and one run per case. "Brightness" is the RMS of the sample-to-sample difference divided by the RMS; higher means less filtering.

**Effect switches edited while Aux is off.** Starting with delay on and reverb off, both switches were flipped in their panels while bypassed. Effects output stayed 0 and dry gain stayed 1. Switching Aux on applied the edits: delay off, reverb on, dry gain 0.5, effects gain 0.36 (volume 6), with effects signal present. Turning reverb off while bypassed and restoring Aux gave no effects signal and dry gain 1.

**Shared link saved with Aux off.** The copied link held `effects_enabled=false`, volume 4 and both effects on. In a clean profile it opened with effects output 0 and dry gain 1. Switching Aux on gave effects gain 0.16 and effects signal, and the settings survived a reload to the bare URL.

**Interrupted startup.** The app was powered off with the filter WASM and impulse response still pending; both arrived while it was off. After power-on the output was 0 at rest, and a note matched the normal-start reference (0.114), with one filter attack and the same number of oscillator starts. Level and silence at rest were unchanged after five more power cycles, all in one AudioContext. Closing the page while both files were pending cancelled both requests, and reopening it gave a normal note. No page errors occurred. Power-off suspends the context, so replacing the engine within one page was not exercised here.

**Blocked filter files.** With the worklet script or the WASM returning 404, the filter alert appeared, output was 0 at rest and after release, and a noise note played unfiltered (brightness 1.41, against about 0.055 filtered). After restoring the file and reloading, the alert was gone and the filtered level returned. With the WASM request left unanswered (before the timeout stopped covering downloads), a note played during the wait, the alert appeared after 15 s and notes still played afterwards.

**Saved filter settings.** After a reload, with no control touched, the cutoff and resonance sent to the filter matched the saved cutoff −2 and emphasis 6, and the first note matched the reference level. Changing them to 0 and 4.5 while the WASM was held sent nothing until the filter was ready, then the latest values. The next note matched a normal load of the same settings (0.146, brightness 0.16). This checks that settings are applied, not that the filter's DSP is accurate.

**Production update and offline.** Two production builds were made from a scratch copy of the working tree; the second had a changed filter worklet and status text. The first installed and controlled the page. With two windows open, the second was offered in both without reloading either, and notes still played. Accepting it reloaded each window once, and both showed the new release. With the server stopped, a reload opened the new release and the filter, delay and reverb loaded from the worker. A note matched the online level and was silent after its tail, with no failed local requests.

**New finding, since fixed: a key held through power-off stayed on.** Holding a computer key, powering off, letting go and powering on left the note sounding (0.114, unchanged 3 s later) with the key shown as pressed, until another note was played and released. The original keyboard code did the same, so this predates the branch. The keyboard ignored releases while the synth was off.

**Power-off release fix.** Pointer and computer-key releases now count while the power is off; new notes stay blocked. Four cases were added to `Keyboard.shortPress.test.tsx`; the two covering this bug failed before the fix. In Chromium, on a production build, the held-key sequence was silent after power-on in 5 of 5 trials, as were two keys let go while off. A key still held when power returns keeps sounding until it is let go. Keys pressed while off made no sound, and 10 instant clicks left nothing sounding. MIDI note-off handling has no power check, so it was not changed; MIDI hardware was not tested.

**Correction: the first power-off fix was incomplete.** The user still got the stuck note in Chrome, Safari and Firefox. The trials above only clicked the switch lever. Clicking the power lamp or its label focuses a hidden checkbox, and the keyboard ignored key-up while any input had focus. This was reproduced on the dev server, along with stuck notes after changing octave while holding a key and after key-up with Cmd down. Each computer key now ends the note it started, whatever the focus, octave or modifiers. Computer keys also play while a checkbox has focus; before, they were silent after a lamp click. Text fields still block them.

The first short-press fix also had a regression: pressing a second key within 5 ms dropped the first note. The waiting note now starts before the next one is scheduled. Tests for all of these failed before the fixes.

In Chromium on the dev server, all 13 sequences were silent after key-up: lever, lamp, label and Space, with and without key repeat, plus the focus, octave and Cmd cases. The Cmd case used a simulated key-up; macOS browsers may not send one while Cmd is held, so that case is not confirmed on real hardware.

**Blip at power-on.** The user then reported that the note no longer stuck, but a short blip of it played when power returned. A release while the context was suspended scheduled a normal fade, which only played on resume: 5 ms, peaking at 0.03–0.10, in 4 of 4 trials with an audio-thread meter. A release while suspended now closes the loudness VCA at once. After the fix, 11 of 12 trials (normal, decay switch on, glide on) were silent; one glide trial had a single 128-sample block at 0.019. New notes still reached the normal level. Two new tests in `useLoudnessEnvelope.test.ts` failed on the old code. Delay or reverb tails frozen by power-off were not tested.

**Safari and Firefox.** The maintainer confirmed on 2026-12-25 that the stuck-note fixes work in Safari and Firefox; browser versions and individual runs were not recorded.

### Pull request review fixes

A review of PR #8 found four bugs, each reproduced by a failing test before it was fixed:

- Any query string, such as `?utm_source=...`, was treated as a shared link: it switched the effects master on and showed the loaded-settings message. The default for older links now applies only when the URL holds synth settings.
- The 15-second filter timeout included downloads, so a slow connection lost the filter until reload. It now starts after the files have downloaded.
- Sliding to another key could leave it silent when React took longer than 5 ms to render. Pressed keys are now tracked synchronously, and focus loss and Escape use the same record.
- With glide off, releasing two held keys within 10 ms briefly replayed the first. The waiting retrigger is now cancelled, or moves to another key still held.

After these fixes, the maintainer was asked to check quick slides, near-simultaneous releases and switching windows while holding a note in Chrome, Safari and Firefox, and reported that everything works. Browser versions and individual runs were not recorded. The query-string and slow-download fixes have automated coverage only.

### Merge checklist

- [x] Recheck the review fixes in a browser: a fully wet reverb patch with delay off must keep dry audio while its impulse response is loading/blocked, and a note released before filter readiness must not produce a late filter-envelope attack.
  - [x] Signal and envelope evidence in Chromium, with the impulse response held and returning 404.
  - [x] Dry fallback confirmed by the user listening.
- [x] Fix the short-click stuck note found in the instrumented recheck.
- [x] User-reported normal sound and silence after the tail in Safari and Firefox (see notes above).
- [x] Verify saved filter/effect settings, release behavior and silence at rest in browser passes; DSP/sample-rate fixes remain separate.
  - [x] Saved settings applied and silence at rest, with signal evidence in Chromium.
  - [x] Fix the note left on when a key is held through power-off.
  - [x] Short-press fix and corrected power-off fix confirmed by the maintainer in Safari and Firefox.
  - [x] Slides and near-simultaneous releases rechecked by the maintainer after the review fixes.
- [x] Verify master Effects/Aux bypass with all delay/reverb combinations; confirm settings survive toggles, edits while bypassed, saved settings and shared links.
  - [x] Signal evidence in Chromium for all four combinations, volume restoration, a volume edit while bypassed, reload and saved-preset round trip.
  - [x] Signal evidence for individual effect-switch edits while bypassed and an Aux-off shared link.
- [x] Verify slow-start interruption and isolated delay loading: reverb should load while delay is held back.
  - [x] Isolated delay loading, with the hold confirmed by the server log.
  - [x] Slow-start interruption by power-off and by closing the page, with recorded evidence.
- [x] Test a changed production build: wait for the update notice, accept it across open windows, then confirm offline loading uses the updated release.
- [x] :4175 power cycles suspended/resumed the AudioContext and the user reported normal sound. Changed-build update and offline behavior were observed as noted above.

### Carried forward

These were not verified in Phase 4:

- Audio interrupted by the browser or operating system: release testing.
- Filter and effect accuracy, including sample rates: Phase 6 and release testing.
- MIDI permission/support status and the meta-CSP warning: Phases 8 and 9.
- Delay or reverb tails frozen by power-off, and a computer key released while Cmd is held on real hardware: release testing.

The unticked procedures below were not run in full as written. Repeat them during release testing.

## Browser verification procedures

Use a fresh development-server page (development does not register a service worker) for network throttling and request-blocking tests. An existing production worker/cache can otherwise satisfy a blocked download. Use the production preview on its separate origin/port for the final normal-start/offline smoke pass.

- [ ] Load a patch with noticeable cutoff/resonance, delay, reverb and a non-default effects volume. Power on and play the first note without first moving another control. Check the saved settings and silence at rest.
- [x] (Chromium, signal level) Throttle or delay the filter worklet/WASM requests. Confirm dry notes can play while the filter loads, then the saved filter settings take effect after initialization. Change cutoff/resonance during loading and check the latest values are applied.
- [x] (Chromium, signal level) Block the filter worklet, then the WASM request in separate cold loads. Confirm the visible filter warning and working dry path. If a request stalls, confirm dry sound continues and the filter connects once it finishes. Restore requests and reload to recover.
- [ ] Delay or block the impulse response. Confirm delay and dry sound remain available and a failed reverb load is reported. Restore it and reload to recover. Delay the delay module separately and confirm reverb can still load.
- [ ] During slow startup, close the page or recreate the engine; check for late connections, duplicate sound, uncaught errors and unexpected noise. Power-cycle repeatedly and test a suspended/resumed audio context.
- [ ] Run the normal-start checks in Chromium, Firefox and Safari where supported. Build/preview and confirm the phase 3 offline/update flow still works with the new versioned worklet.

Record browsers, outcomes and any failures here when repeating them. Voice handover, oscillator lifetime and DSP/sample-rate corrections remain in the later release phases.
