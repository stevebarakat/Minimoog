# OSC3 keyboard-off proposal after PR #30

Status: architecture and compatibility policy approved by the maintainer; implemented on `fix/osc3-keyboard-independent-pitch` from latest main `3ee013e`, merged as [PR #31](https://github.com/stevebarakat/Minimoog/pull/31), merge `ce86b36`. PR #30 completed the test/documentation/licensing follow-ups with 989 application tests / 66 files and 78 DSP/runtime checks.

The maintainer approved H8=440 Hz as an **application approximation**, the proposed logarithmic six-octave taper across −8…+8 with the same slope for valid saved values up to ±12, preserved master tuning/bend/modulation, and a continuous 3 ms mode bridge shortened where necessary to retain tracked deadlines. Newly audible off-mode patches are intentional. The synthetic modulation source stays unchanged and LO calibration remains separate. The investigation/proposal below records the evidence and design; the implementation and verification section records delivered behavior.

## Evidence and limits

The original [Minimoog operation manual, Oscillator Bank §5 and Controllers](https://device.report/m/cc17b7bc53459dc6d7cdfba6e2d1fff7cc9e5cbbff1b122784f86e272ddbd724) describes key-independent pitch with OSC3 control off, audible OSC3 selected separately at the mixer, and a six-octave frequency-control sweep. It also uses OSC3 as a control source with its mixer switch off. This establishes separate pitch/mixer functions, not an output bypass or an exact neutral frequency.

The original [service manual, §5.36](https://manualzz.com/doc/8128707/moog-minimoog-model-204d-synthesizer-service-manual) specifies sawtooth LO/off/minimum clicks two to five seconds apart (approximately 0.2–0.5 Hz), and overlap between LO's high end and 32′'s low end. It does not give a precise centered 8′/keyboard-off anchor in that procedure.

Consequently, **an exact hardware Hz table is not established**. Broad instrument-wide frequency specifications, forum measurements, other emulators and the app's synthetic 10 Hz source are insufficient substitutes. A calibrated physical instrument or a substantiated schematic/control-voltage derivation would be needed to claim a hardware-accurate anchor, pot law and LO ratio. The six-octave span alone cannot identify the center frequency or prove a perfectly logarithmic knob taper.

## Investigation baseline (`3ee013e`, before implementation)

| Concern | Current source and behavior |
| --- | --- |
| Persistent source | `useOscillatorFactory.ts` creates one voice per context/mixer generation and starts it at unscaled 440 Hz. OSC3 uses the same hook/base oscillator as other voices; app config in `useAudio.ts` supplies fine detune 0 and volume boost 1. |
| Note/glide ownership | `useEnvelopes.ts` sends every owned note/handback to all three factories, including OSC3 when control is off. `VoiceFrequency` alone writes oscillator frequency automation, with a note segment and a separate tuning segment. |
| Muting defect | Factory gain is gated by both `oscillator3.enabled` and `osc3Control`. Turning keyboard control off therefore silences its mixer lane, even while the source and pitch updates continue. |
| Mixer controls | Oscillator volume/mixer enablement already exist independently in state. They should determine OSC3's gain; the keyboard switch should select its pitch mode. |
| Tuning | `calculateTuningRatio` combines master tune, oscillator frequency setting and fine cents. Each semitone setting is bounded to ±12; OSC3's UI knob exposes −8…+8 in steps of 1. Those domains differ and require an explicit off-mode interpretation for stored values outside the UI span. |
| Range | `rangeToMultiplier` is 32′=.25, 16′=.5, 8′=1, 4′=2, 2′=4; LO=.5 duplicates 16′. The same table is used by the synthetic source. |
| Bend/modulation | Intrinsic detune owns the app's ±200-cent bend. Three graph-owned modulation lanes add up to ±150 cents, with existing depth ramps and a 16 ms sampler. They currently apply to OSC3 regardless of keyboard control. |
| Routing and gate | OSC3 gain feeds the common mixer, then the filter and shared loudness VCA. The VCA starts closed. Failed/loading filter fallback remains mixer→VCA. Key events still select shared filter tracking and trigger the common contours. |
| Synthetic source | `useModulationSources.ts` generates an analytic OSC3-shaped signal at `10 * rangeToMultiplier[oscillator3.range]` Hz, phase based on AudioContext time. It uses waveform/range but not the audible oscillator's actual pitch/phase, frequency knob, master tune, bend, mixer enable or osc3Control. Its code comment does not establish hardware accuracy. |
| Source consumers | `useModulation.ts` feeds this same source function into filter modulation and the oscillator modulation manager. Noise/EG alternatives have stateful behavior and existing independent sample calls. Audio-rate oscillator output is not tapped for modulation. |

This is not merely a gain fix: removing the gate alone would expose keyboard-tracked OSC3. Ignoring new notes alone would instead freeze the last played pitch, making the result depend on history. Neither is a defined keyboard-independent mapping.

## Approved musical behavior

- Mixer enable/volume determines whether OSC3 reaches the shared mixer in both keyboard modes. No switch interaction overwrites mixer settings.
- With control on, preserve current note priority, tuning, glide, bend, modulation and held-note semantics.
- With control off, select a fixed reference independent of the last/held note. Keys can still gate the shared VCA and change shared filter tracking, so the output is not independent of every keyboard effect. It is a gated fixed-pitch voice, not an always-audible bypass drone.
- Do not retrigger either envelope when changing modes. Keep one phase-continuous native source, its existing gain and routing, and its existing lifetime.
- Distinct pitches cannot be switched instantaneously without a frequency step. Use an explicit short continuous bridge through the existing frequency owner; do not promise both an instantaneous new pitch and zero pitch discontinuity. Recommend the existing 3 ms pitch-transition policy. Listening remains required for waveform/filter transients.

## Approved frequency mapping

Define `H8` as the keyboard-off, neutral-tuning, centered-knob 8′ reference. Keep the existing normal footage factors `r`. For UI value `x` in −8…+8, a **proposed log-linear application mapping** is:

`unbentOffHz = H8 * r * 2^(3*x/8) * 2^(masterTune/12)`

This spans six octaves over the visible knob travel. It is an application transfer-function proposal, not an independently established hardware taper. Preserve current waveform generation and apply existing independent bend/modulation afterward. The sole owner must continue to apply existing finite/clipping/sample-rate headroom guards; the formula describes the unsaturated target only. Wide tuning must not accidentally pass through the existing ±12-semitone oscillator-tuning clamp or be counted twice.

The maintainer selected **H8=440 Hz as an explicit project approximation** because 440 is the existing factory startup reference, not because the manuals establish it for keyboard-off hardware. At neutral master tune and x=0, 32′…2′ are 110/220/440/880/1760 Hz. At 8′ the visible endpoints are 55 and 3520 Hz before guards. This must not be labeled authentic hardware calibration.

The valid saved frequency domain is ±12 while the visible travel is ±8. Saved values remain unchanged and use the same slope outside visible travel (up to ±4.5 octaves before guards). The existing finite-value and valid-domain bounds remain; malformed values are not an invitation to extrapolate without safeguards. Keyboard-on mapping and serialization remain unchanged.

Master tune, ±200-cent bend and the existing oscillator-modulation lane remain active while off. This preserves the app's pitch-composition contracts; the exact original instrument's keyboard-off bend path is not established here.

## Single-owner architecture

Keep `useEnvelopes` and MIDI ownership unchanged: all owned note events still reach OSC3. Extend the existing `VoiceFrequency` object's mode selection, using its existing note/tuning segments and one native `LinearAutomation` output schedule. Do not add a second held-note collection or another frequency writer.

While off, update the existing note segment logically so the owner knows the selected note, priority handbacks, glide trajectory and original deadlines. New note segments must start from the logical tracked-note trajectory, **not the audible fixed output**. The present `setNote` rebase-from-output logic therefore needs an explicit mode-aware treatment; suppressing native writes in the factory alone is insufficient. Select the fixed reference only for audible rendering. No hidden oscillator or second AudioParam is needed to maintain a mathematical segment.

Re-enabling control must bridge to the current tracked trajectory, then continue its remaining glide. Split the bridge at existing glide/tuning deadlines where needed so it cannot extend the logical glide. If the deadline has passed, settle at the owned note. Keep the existing owner authoritative over clipping and tuning; bridge from its current scheduled output, not a stale AudioParam getter. In idle/release, retain the current last-note policy instead of inventing a new active key. Before any note, the existing startup reference remains the tracked-mode fallback.

Publish mode/reference/tuning inputs coherently inside the existing factory/base-owner path, avoiding transient double tuning or two effects racing to select different frequencies. New events arriving during mode changes must still update the same owner. Keep source lifecycle effects dependent only on context/mixer, as now.

Affected production files: `useOscillatorFactory.ts`, `baseOscillator.ts`, `voiceFrequency.ts`, `frequencyUtils.ts` and the existing voice interface. The added pitch-control method stays on that interface. Oscillator 1/2 behavior, shared note ownership, filter/VCA events, waveform warmth and graph topology remain protected.

## Audible oscillator versus modulation source

Recommend leaving `useModulationSources`, both modulation consumers, their sampling cadence and stateful noise/EG calls unchanged in this PR. Its analytic range-dependent source can run even with the OSC3 mixer disabled. It remains intentionally decoupled from audible OSC3; a frequency-knob edit in this correction would affect the audible fixed voice but not that synthetic source. That is a documented hardware-fidelity limitation, not something this proposal conceals.

Connecting the real waveform to modulation would change phase, rate, feedback/self-modulation behavior and spectral content. Sampling an audio node would introduce another signal path/probe; recreating its phase analytically would require synchronization and could alter stateful source calls. Neither is necessary to fix mixer/pitch-mode semantics. Such changes need their own evidence and musical approval.

## LO: keep a separate PR

LO calibration remains separate. The current shared .5 factor is wrong as a sub-audio calibration, but changing it here would affect all oscillator voices and the synthetic source. The normal 20 Hz unscaled base floor also limits low-frequency targets; selecting a tiny multiplier does not by itself establish the right operating range. A correct low-rate policy must address the physical anchor, knob law, range overlap, finite/sample-rate guards and source compatibility together.

Do not infer an exact LO ratio from the service-manual interval band or the synthetic source's 5 Hz LO setting. Do not lower the global frequency floor, change other ranges or invent a full Hz table in the OSC3 correction. With the project-approximation anchor, keep LO at its current factor, prominently documenting that it remains equivalent to 16′ and is not hardware-accurate. With a calibrated hardware anchor, reconsider required lower-bound behavior explicitly before implementation.

## Compatibility and validation plan

Enabling OSC3 in an existing patch with keyboard control off will now contribute sound whenever the shared VCA is open. Previously silent saved patches may become louder or change intervals. The wide off-mode knob interpretation also changes the meaning of its stored frequency setting while off. Do not silently change enable flags, saved values or URL fields. A patch relying on audible OSC3 off as a mute must use its mixer switch instead. Preserve on-mode note, pitch and waveform contracts.

Update the earlier PR #23 assertions that expected mixer muting off, while retaining their held-note rejoin and ownership protections. Regression coverage should include startup off, arbitrary note history, mixer independence, no-note silence through the VCA, sustained/releasing voices, waveform/range/live tuning changes, both glide directions and near-deadline mode toggles, bend/modulation combinations, clipped targets, partial startup, context replacement, power reuse and stale callbacks. Compare the single owner's logical trajectory at the original glide deadline and verify no envelope retrigger or new graph resources.

Use the recording automation harness plus muted native rendered pitch/RMS checks at actual 44.1/48/96 kHz. Confirm constant off-mode pitch across different input notes, correct fixed-reference endpoints, continuity through mode bridges, current held-note pitch when re-enabled, stable three voice/three modulation sources and unchanged synthetic-source sample outputs/call counts. Test historical implementations that only unmute, only ignore note events, retain stale pitch, reset glide or alter the synthetic source. Then run the full gate and separately assess listening quality. This was the approved validation plan; completed checks and limits are recorded below.

## Approved implementation

`useOscillatorFactory.ts` now derives gain solely from mixer enablement and volume. Its OSC3 control effect publishes the tracked semitone-tuning ratio and fixed-pitch reference together through `setPitchControls`; OSC1/2 retain their existing tuning API. `osc3FixedFrequency` in `frequencyUtils.ts` implements the approximate mapping above before the existing unscaled floor, footage scaling and post-footage Nyquist headroom. No oscillator waveforms or bend/modulation lanes change.

`VoiceFrequency` remains the sole native frequency writer. It retains a bounded set of linear tracked-output points composed from its existing note/tuning segments, so off-mode note events, interrupted glides, priority handbacks and tuning edits continue the same logical trajectory as a tracked reference voice. This stores mathematical automation, not another note-ownership ledger, source or timer. Off-mode note events do not rewrite the fixed audible schedule. Range changes retain the preexisting base-oscillator retarget policy; they are not a new glide policy.

Native output selects either bounded fixed Hz or those tracked points. Both directions begin at the owner's scheduled audible value. Rejoin uses at most 3 ms and stops at a nearer existing deadline; it then follows the remaining tracked points. A new note during a bridge rebases the logical note from tracked pitch, while native automation stays continuous. Mode changes preserve the shared gate, filter events, persistent graph and modulation-source registrations.

The original PR #23 gain-only activation assertions and the corresponding pre-ready MIDI/native fixtures are updated specifically for the approved pitch-mode change: mixer gain remains open off-keyboard; rejoin may write OSC3 frequency; OSC1/2 schedules, envelope events and resource counts remain protected. No production note/MIDI ownership code changes.

## Verification and remaining limits

Complete quality gate: **1,026 ordinary application tests across 67 files**, zero expected failures; ESLint, CSS lint, application/test TypeScript, Emscripten 4.0.14 byte-for-byte filter rebuild, **78 DSP/runtime checks**, production build, filter source/license/distribution validation and all six audio/offline asset checks pass. No filter source, WASM, processor or static audio baseline changes are included.

The new 37-case focused fixture covers fixed pitch across note history, independent mixer controls/shared VCA, all current ranges including unchanged LO, visible and saved knob values, tuning/bend/modulation, finite-frequency headroom at three rates, both hold implementations, interrupted glides/priority handbacks, rapid/near-deadline switches, new notes during mode/tuning bridges, release, context replacement/stale callbacks and unchanged analytic source output. Earlier mute-only assertions change only where the approved policy requires it.

`scripts/osc3-keyboard-off-mutations.mjs` uses an isolated archive, not working-tree edits. Historical main `3ee013e` and an unmute-only historical variant each fail 22 focused cases. Seven targeted mutations are rejected with assertion failures and no fixture TypeError/ReferenceError/SyntaxError: mixer muting (3), frozen logical notes (25), rebasing notes from fixed pitch (7), rebasing tuning from fixed pitch (2), delayed rejoin (10), one-octave knob law (16), and instantaneous fixed-pitch switching (2). A first tuning mutation survived a check that observed only after its tuning bridge ended; a new gate during that bridge now proves the logical rebase and rejects it.

Native runs use isolated **Chrome for Testing 143.0.7499.4 on macOS**, requested and actual **44,100 / 48,000 / 96,000 Hz**, with hardware output routed through a zero-gain sink and no system volume/mute change. Listening is not performed.

- The source-served hook graph retains 57 rendered pitch checks, nine OSC3 sustain/overlap/handback rejoins and six original native/fallback automation renders. Twelve new two-channel offline renders observe the actual owner's frequency automation as DC per sample, including hidden handback, tuning edits, continuous rejoin and a nearer original deadline. This verifies automation, not waveform/filter timbre. OSC1/2 frequency, every detune lane, shared gate and graph-registration guards remain enforced.
- The **production build** passes 27 OSC3 pages / **81 final-path rendered pitch/release checks**: neutral, visible ±8 and saved ±12, 32′/2′, live keyboard-control rejoin, master/bend and held EG modulation. Every page retains one context, three voices, three modulation sources, zero source stops and one shared attack.
- The full development app separately exercises live knob/range/wheel/mixer edits, shared release, power reuse and both pre-filter and final-path pitch: 49 pitch observations per rate (19 focused OSC3 cases), each checked in both audio paths. Dry mixer mute is exactly zero; final note-off and power-reuse idle are exactly zero. Per-rate measurements and the distinct downstream filter-tail observations are retained in the evidence file.

Fixture corrections are explicit: modulation URL decoding requires `lfo_waveform`, so the production matrix supplies it rather than testing a silently disabled switch. The wide-range development pitch fixture opens the existing filter to cutoff 5; at cutoff 0 the highest saved pitch had no usable final-output zero crossings despite correct pre-filter pitch (approximately 9,956.063 Hz). Expected pitches and sample-span-derived bounds are unchanged. Mixer mute is measured after the dry voice gain; final filter tails with the VCA held open are recorded separately. Final note-off and idle/power-reuse output must still reach zero. These adjustments do not retune coefficients or assert filter sample-rate fidelity.

Retained results: [osc3-keyboard-off-evidence.json](osc3-keyboard-off-evidence.json). Reproduce with a fresh isolated headless Chromium debugging profile at port 9250, autoplay enabled, Vite at port 5173 and the built preview at port 5192. Run the native commands sequentially against that profile:

```sh
node scripts/osc3-keyboard-off-mutations.mjs /tmp/osc3-mutations.json
VOICE_BROWSER_URL=http://127.0.0.1:9250 VOICE_APP_URL=http://localhost:5173 node scripts/voice-browser.check.mjs /tmp/osc3-native.json
for rate in 44100 48000 96000; do
  VOICE_BROWSER_URL=http://127.0.0.1:9250 VOICE_APP_URL=http://localhost:5173 node scripts/voice-app.check.mjs /tmp/osc3-app-$rate.json --rate=$rate
done
VOICE_BROWSER_URL=http://127.0.0.1:9250 VOICE_APP_URL=http://localhost:5192 node scripts/midi-readiness.check.mjs /tmp/osc3-production.json --osc3
```

Keyboard-off OSC3 is a **gated fixed-pitch voice**, not an always-audible output bypass. Audible OSC3 and its synthetic OSC3 modulation source remain decoupled in rate, knob response and phase. LO still duplicates 16′. The 440 Hz anchor and logarithmic taper remain application approximations. Automated correctness does not establish hardware calibration or listening quality; neither is claimed.

Filter coefficients, delay buffers, WASM behavior, MIDI policy, branding and analog warmth remain unchanged. Neither Huovilainen processor is removed or renamed. Source/modulation unification and unused-processor removal are separate future work.


## Follow-up after merge

The [LO investigation](lo-range-proposal.md) adds an isolated footage-only fixed-pitch regression; removing the owner's `rangeChanged` condition fails it. It also corrects the stale gain-only comment in `useEnvelopes.ts` without changing emitted JavaScript. Space Mod, Dream Pad and Watery Lead are the three factory presets whose enabled off-keyboard OSC3 became audible in PR #31; their settings are unchanged and **manual listening remains pending for all three**. The LO proposal records their settings, startup-readiness investigation, later validation baseline and guard/source decisions. This does not change the original PR #31 measurements above.
