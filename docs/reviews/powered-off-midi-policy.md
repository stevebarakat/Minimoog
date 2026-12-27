# Explicit powered-off MIDI admission

Baseline: latest main `bf35457`, merged PR #32: 1,035 application tests / 67 files, 78 DSP/runtime checks. Approved policy: ignore new positive-velocity MIDI note-ons during explicit power-off, retain all cleanup paths, and preserve initialization ownership and legitimate held notes.

## Investigation and implementation

`audioPowerLifecycle.ts` already owns context-scoped explicit power intent. `useInstrumentPower` sets that marker synchronously before awaiting suspension and clears it before resume; refused/late power transitions settle against the latest intent. Browser-driven suspension does not set the marker. A null context during initial graph readiness is not explicit power-off. Store `isReady` is publication/readiness, not a power-policy oracle.

`useMidiMessageHandler.ts` now reads the current store context and explicit marker at event dispatch. It rejects only a positive-velocity note-on while that context is explicitly off, before changing the adapter's existing pressed-key map or calling the ownership gate. The synchronous read avoids stale React closures and does not rebind MIDI ports on power changes. Velocity-zero note-on, note-off, CC120, CC123 and disconnect paths remain active.

This placement preserves both existing ownership structures: the MIDI adapter's physical-key bookkeeping and the synth's authoritative cross-source ledger. No new note collection or lifecycle state machine is added. Rejecting admission inside the synth after modifying the adapter could accidentally erase a preexisting physical-key entry on a repeated off-time note-on; the pre-admission guard avoids that. Existing device/channel tuple identity, repeated-note deduplication, source handback, filter readiness cancellation, release-tail provenance and graph lifetime remain unchanged.

The tests cover explicit intent before the browser actually suspends, pending graph initialization, repeated off-time notes (including the same pitch as a legitimate held note), overlapping devices/channels, cleanup during off, browser suspension and power-on intent before readiness publication. Existing pre-context readiness, generation replacement, panic, disconnect, handback, tail and power-reuse cases remain active. The existing power-lifecycle tests separately exercise refused/late suspend/resume races; no changes to that lifecycle are made here.

## Verification

The focused fixture adds ten policy cases. Historical `bf35457` fails five behavioral assertions; the other new cases protect retained cleanup behavior. Isolated mutations treating `isReady` as power fail 40 cases; treating native suspension as explicit off fails five. There are no TypeError/ReferenceError/SyntaxError fixture failures in those rejection runs.

Synthetic modulation tests pin all six independent rates: 32′=2.5 Hz, 16′=5 Hz, 8′=10 Hz, 4′=20 Hz, 2′=40 Hz and LO=5 Hz. A half-rate normal-range mutation fails six cases. These are test-only contracts; modulation implementation, oscillator mappings and factory presets do not change.

Complete quality gate: **1,051 application tests / 67 files**, **78 DSP/runtime checks**, six audio/offline checks, lint/CSS/app/test types, exact WASM rebuild, production build and source/license/distribution validation pass. Native verification passes **24 readiness/power pages / 126 rendered checks and 24 publication checks**, plus **nine panic/effects pages / 48 signal checks**, at actual 44.1/48/96 kHz. The complete gate and native measurements are retained in [powered-off-midi-evidence.json](powered-off-midi-evidence.json). Native runs use the production app, simulated MIDI devices, real DOM power controls and actual 44.1/48/96 kHz contexts, with zero-gain hardware sinks and no system-volume changes. The default readiness/disconnect/publication matrix now includes the power-policy scenario. Existing panic/effects-tail scenarios are also rerun. Physical MIDI, manual listening and other-browser/device verification remain open.

Reproduce against a fresh isolated headless Chromium CDP profile and built preview:

```sh
node scripts/powered-off-midi-mutations.mjs /tmp/power-mutations.json
VOICE_BROWSER_URL=http://127.0.0.1:9255 VOICE_APP_URL=http://localhost:5192 node scripts/midi-readiness.check.mjs /tmp/power-native.json
VOICE_BROWSER_URL=http://127.0.0.1:9255 VOICE_APP_URL=http://localhost:5192 node scripts/midi-readiness.check.mjs /tmp/power-panic.json --panic
```

## PR #32 capture-reporting follow-up

LO is an **approximate application mapping**, not verified hardware calibration. Historical titles/commit messages containing “calibrate” do not establish a calibrated instrument model. The 440 Hz anchor, logarithmic taper and 1/128 LO factor remain application choices; hardware verification remains pending.

The PR #32 evidence combines older harness revisions: 44.1/48 kHz passed with the initial whole capture; 96 kHz used boundary trimming and longest contiguous crossing-run selection after earlier failures. These runs must not be presented as a uniform recorder-version matrix. Retained scalar summaries omit raw sample buffers, per-chunk playback timestamps, complete discontinuity locations/count denominators, selected-run start/end samples and recorder/source-version fingerprints. The `discardedIntervals` count does not fully characterize dropped transport frames or prove their cause. The two failed 96 kHz readings remain failures, not passes; median-based run selection supports pitch in the selected interval, not glitch-free output throughout the recording.

Future recorder work should retain those missing fields and distinguish transport interruptions from oscillator/output faults. Recorder redesign and the separate bounded startup-readiness improvement remain deferred. No recorder algorithm or startup-wait changes are included here. Space Mod, Dream Pad and Watery Lead remain unchanged and pending manual listening; all hardware, DSP fidelity and processor-cleanup tasks remain open.


Powered-off MIDI policy: [PR #33](https://github.com/stevebarakat/Minimoog/pull/33), implementation `1cb8c8a`, is open for independent review; not merged.
