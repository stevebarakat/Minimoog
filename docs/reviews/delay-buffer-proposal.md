# Delay-buffer sizing and safety proposal

Status: **approved and implemented, awaiting independent review**. [Implementation and evidence](delay-buffer-implementation.md). The investigation checkpoint below is historical; its defective measurements are not current candidate results. Baseline main `6687c31`, merged PR #36. Phase 5 remains complete. Permitted filter regression/documentation follow-ups are included; no filter DSP, oscillator scheduling, source architecture or preset changes.

## Ownership and current behavior

`useEffectsNodes.ts` loads the content-versioned delay worklet and creates one mono node per context generation. Its input is `loudnessEnvelopeGain → delayMixGain`; the node feeds `effectsGain → masterGain`, parallel to the existing dry/reverb paths. Module-load failure uses a pooled native DelayNode with maximum two seconds; runtime processor failure disconnects the branch and publishes an error. Async cancellation/teardown disconnects owned nodes, clears error callbacks and releases pool resources. There is no per-note delay node or held-note ownership. Native fallback has limited controls; changing it is not required for this buffer correction.

`useDelayParameters.ts` maps the 0–10 time knob to `max(.001, time/10*2)` **seconds**, despite the local variable name `delayTimeMs`. Feedback maps to 0–0.95, wet to mix/10, internal dry to 1-wet. The branch input gain also uses mix/10; preserve this existing gain law. AudioParam descriptors support .001–2 seconds, k-rate control; other parameters are similarly k-rate. Preserve these mappings and supported endpoints.

The worklet allocates **88,200 Float32 samples** (`44100*2`), with integer read/write indices. `floor(delayTime*sampleRate)` uses actual rate, but allocation does not. Each enabled sample reads before writing `input + delayed*feedback`, mixes wet/dry, and advances/wraps indices. There is no interpolation: fractional delays truncate to a whole sample (error less than one sample). This integer-tap character is intended to remain, including immediate block-boundary tap jumps during edits. No need for fractional interpolation, crossfades, new nodes or timers.

The constructor reads `options.delayTime` etc., whereas the caller supplies nested `processorOptions`; `||` also discards explicit zero. Browser AudioParam defaults and subsequent hook updates take over during processing. Record this initialization mismatch separately: it does not cause the buffer/index defect, and correcting it is not necessary to preserve current published parameter behavior. Do not quietly expand this PR into parameter-initialization redesign.

## Reproduced defects

[VM evidence](delay-buffer-vm-evidence.json), produced by the [read-only shipped-processor probe](delay-buffer-characterization.mjs), and [native evidence](delay-buffer-native-evidence.json), from [native OfflineAudioContext renders](delay-buffer-native.mjs), use the unchanged production file. Native contexts report requested **and actual 44.1/48/96 kHz**. A unit impulse is rendered wet-only, feedback zero, for three seconds; outputs go to offline buffers, not speakers.

| Rate | Current capacity in seconds | Selected observations |
| --- | --- | --- |
| 44,100 | 2 | .001 s becomes 44 frames / .997732 ms; .1/1/2 s echoes at 4,410/44,100/88,200 frames; finite |
| 48,000 | 1.8375 | .001/.1/1 s correct; 2 s produces non-finite output from frame zero throughout the native three-second capture |
| 96,000 | .91875 | .001/.1 s correct; 1 and 2 s produce non-finite output from frame zero throughout the native three-second capture |

`(writeIndex - delaySamples + bufferSize) % bufferSize` adds the size only once. JavaScript remainder retains a negative sign. When the tap is too far behind, the read index is negative; typed-array lookup returns undefined. Multiplication/addition produces NaN **even with zero feedback or wet gain**, and the write poisons the feedback buffer. The loop increments may eventually bring the index into range, but previously written NaNs continue circulating; ordinary valid parameter changes are not a reliable recovery. No buffer clearing/reset API is supplied.

A non-negative modulo alone would prevent invalid indexing but still alias delays longer than the capacity to the wrong physical time. Live-change VM probes after 40,064 warm-up frames demonstrate finite wrong-time echoes: requested 2 s at 48 kHz returns in .1625 s; requested 1 s at 96 kHz returns in .08125 s. Both allocation and wrap policy must be corrected.

Capacity thresholds correspond to knob **9.1875 at 48 kHz** and **4.59375 at 96 kHz**, not only the 2-second endpoint at 96 kHz. Exact capacity is valid: because the read precedes the write, a coincident index reads the sample from one complete ring ago (two seconds at 44.1 kHz), not zero delay. No fractional array index is generated on supported parameter paths; out-of-bounds here is negative indexing, not a need for interpolation.

## Live controls and lifecycle

Time changes reposition the read head immediately at the current write head; they can click/discontinue even within a valid range. That is existing behavior, not authorization for resampling/glide/crossfade changes. Feedback uses the same delayed tap and remains bounded by the existing .95 descriptor for valid native controls. Preserve repeat amplitude/mix law and test repeated wraps, long ringing and parameter edits.

Direct `enabled=0` worklet bypass outputs raw input and freezes the ring/indices. Application delay-disable instead sets **input mix gain to zero**, skips parameter updates while disabled, and leaves the processor enabled, so existing tails continue in the feedback loop. Aux/master effects bypass and the shared VCA are separate gates. Preserve this distinction and tail policy; do not add a buffer-clear-on-bypass behavior.

Power suspends/resumes the same AudioContext and graph. Delay storage and audio-time positions survive, while render-time progression stops during suspension. Teardown/context replacement disconnects the old branch; a new worklet gets a new buffer. GC/reclamation is browser-owned; do not promise immediate memory freeing or introduce a stop timer. Existing graph readiness, cancellation, effects/panic-tail and power-reuse tests remain relevant.

## Minimal proposed production correction

1. Allocate `ceil(sampleRate*2)` samples per existing processor instance, once. At 44.1/48/96 kHz this is 88,200/96,000/192,000 floats (352,800/384,000/768,000 bytes). Preserve the 44.1k allocation and read-before-write full-ring endpoint. No extra sentinel sample is needed for the current integer tap.
2. Compute the integer delay as today, use a canonical non-negative wrap such as `((write-delaySamples)%size+size)%size`, and maintain both indices inside [0,size). Keep the existing process/update paths and k-rate behavior.
3. Native AudioParams already enforce the supported .001–2-second range and finite setter inputs. Decide explicitly whether to add narrow internal finite/range validation for direct/hostile processor fixtures: reject invalid delay values by retaining the last valid value, clamp finite out-of-range values only if approved. Do not mask poisoned output with a limiter, a blanket NaN-to-zero pass or recurring buffer resets. No UI range or feedback law change is proposed.

**Approval requested** for actual-rate allocation + safe wrapping with integer taps and unchanged time-change/bypass/tail character. The constructor-options mismatch is a separate maintenance decision, not a demonstrated dependency. If defensive normalization is included, approve its exact invalid-input policy first; the supported browser control path does not require a new state machine.

## Compatibility and verification plan

Valid 44.1k delay timing/feedback/mix should be unchanged, including the 2-second full-ring case. Previously broken long 48/96k patches gain the intended physical delay, an intentional correction without preset retuning/migration. No filter/WASM changes are needed. Generated content hash and release manifest will change for the delay worklet; verify production/offline upgrade loading and preserve existing licensing/attribution. Saved delay knobs remain unchanged.

Reuse VM and native probes as permanent behavioral regressions after approval. Before implementation, convert expected defect observations into assertions that fail historical code. Cover actual rates, .001/.1/1/1.9/2 s, capacity boundaries and non-integral sample positions, at least several complete wraps, and warm write-head positions. Assert first and repeated echoes within the existing integer-floor quantization (one sample), finite output and repeat gain at feedback 0/.3/.95. Check exact maximum is two seconds rather than zero or a wrapped shorter delay. Mutate allocation back to 88,200, wrap back to signed remainder, introduce an off-by-one ring, and change floor to fractional indexing; require meaningful output/time failures.

Exercise minimum→maximum→minimum live changes, edits while ringing, internal bypass versus app mix-disable/Aux bypass, suspend/resume retained tails, graph replacement and teardown, async failure/native fallback. Preserve existing routing/gain laws and source counts. Native production-app audio at actual 44.1/48/96 kHz must verify timing/finite tails and power reuse; OfflineAudioContext alone does not establish app lifecycle correctness. Run the complete gate, versioned assets/distribution/offline checks and targeted native integration. Manual listening for clicks/feedback character remains separate, as do physical MIDI, Firefox/Safari and all retained release checks.

## PR #36 review follow-ups

See [the attributed review record](pr36-independent-follow-ups.md). Five targeted tests cover real resonance smoothing progression at 44.1/48/96 kHz and the normalized .48 cutoff clamp at 48/96 kHz. The assertions read actual feedback/tuning coefficients after processing; they do not add production getters or rely only on a smoothing configuration value. Fixed resonance smoothing and a fixed 21,168 Hz clamp both fail named assertions in isolated compiled mutations. [Mutation evidence](pr36-followup-mutations.json). Existing tolerances and production DSP are unchanged.

This branch stops for architectural approval. It does not implement a delay correction or claim subjective listening/browser/hardware release completion.
