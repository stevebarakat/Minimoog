# PR #36 independent review and bounded follow-ups

Source: maintainer-supplied Claude independent review of PR #36 at `e446712`, supplied through the development conversation on **2026-12-27**. Reviewer-reported measurements below were **not reproduced by this branch**; raw artifacts/scripts were not supplied. The GitHub discussion consulted contained no such review data. Reviewer found no blocking defects and recommended MERGE; PR #36 merged as `6687c31`.

| Reviewer measurement region | Maximum cross-rate magnitude difference versus 44.1 kHz |
| --- | --- |
| Declared acceptance band, resonance 0–1, denser grid | 0.40 dB |
| Cutoff up to 20 kHz; signal up to 10 kHz | About 0.9 dB |
| Signal up to 18 kHz | 3.6 dB |
| Resonance 2, near self-oscillation | 4.7 dB |

The review's independently derived closed-form transfer function matched compiled output within **0.074 dB at resonance 0–1**. The implementation's 0.344 dB result sampled a coarser grid; its JS reference repeats the recurrence rather than independently deriving the mathematics. Neither result establishes mathematically equivalent response at every rate/frequency. Historical 96k response differences reached 20 dB. App Emphasis maps only to resonance 1; resonance 2 is outside normal UI range. No retuning is authorized by wider-band differences.

Reviewer also reported **768,000 bit-identical 44.1k samples** versus historical main, with/without the setter, **4.524 ms DC** and **27.548 ms parameter smoothing** time constants across eight rates from 8–384 kHz. These supplement, not replace, retained implementation evidence and do not certify listening fidelity.

## Remaining native measurement intermittence

Reviewer observed **11/12 corrected composition passes**, with one **release-phase zero-wheel ratio 0.824** outside the existing ±15% bound. Kernel modes were bit-identical; reviewer attributed the failure to capture timing, which could shift this statistic by more than 15%. Historical missing-simultaneous-contribution failure did not recur in the 12 corrected runs but occurred in one of two historical runs.

Retain measurement reliability work as open. PR #36's seven passing corrected runs did not eliminate intermittence. Do not relax thresholds or reclassify a measured violation as a pass. A separate harness investigation should align audio-time windows and retain raw traces/phase state without altering production DSP or claiming this explanation independently proved from unavailable raw artifacts.

## New regression evidence

Actual-rate resonance progression now checks the feedback coefficient after each block against the independently computed reference-time alpha. Normalized-clamp tests drive cutoff above .48*Fs at 48/96k and verify tuning against **fc=.48**, not a fixed physical-Hz endpoint. Five cases pass; isolated fixed-resonance-smoothing and fixed-Hz-clamp mutations fail those named assertions. Existing filter numerical/baseline tolerances are unchanged. Full DSP suite: **112 checks** (107 + five). No executable C, WASM or processor change.

## Stress bounds: proposal only

The 200,000 ceiling is approximately **78 times** the observed 2,553 peak. That peak occurred at legacy resonance 2/high cutoff and also existed on historical 44.1k main. Passing that ceiling establishes only a coarse catastrophic-runaway guard, not close calibration or safe listening levels.

Propose separate, predeclared per-regime bounds: retain historical/reference waveforms at each actual rate, input level, cutoff and resonance; measure peak/RMS, tail growth/decay and response to impulses/DC/live edits over multiple phases and long renders. Quantify float/window/run variability before fixing modest uncertainty margins around each reference envelope. Keep normal UI resonance ≤1 separate from legacy resonance 2. Use analytic/independently derived checks where linearization is valid and empirical long-run bounds where it is not. Require gain-growth and late-run runaway mutations to fail. Do not select bounds from candidate output, simply scale 2,553 into a universal limit, reduce resonant output in production, or regenerate static baselines to obtain passes. No stress bound is tightened or relaxed here.

Firefox, Safari, physical MIDI, preset/custom LO listening and all manual release tasks remain outstanding.
