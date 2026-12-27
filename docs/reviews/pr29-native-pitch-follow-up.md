# Separate test-only follow-up: native pitch references

Recorded while investigating PR #29 at `347d7e6`. Do not bundle these corrections with filter ownership or change production pitch to satisfy the stale expectations.

| File | Stale expectation | Required test-only correction |
| --- | --- | --- |
| `scripts/midi-readiness.check.mjs:56` | `440 * 2 ** ((midi - 69) / 12) / 2` | Remove `/ 2` for 8′ patches. |
| `scripts/voice-app.check.mjs:91` | `220 * 2 ** (fine / 1200)` | Use `440 * 2 ** (fine / 1200)` for 8′ patches. |

PR #28 changed 8′ to ×1. OSC1/2/3 retain +2/−1/0-cent factory offsets; tuning, bend, modulation, all numerical error bounds and the actual sample-rate assertions must remain. Audit derived expectations for the same stale assumption. Run the relevant production-app pitch paths sequentially at actual 44.1, 48 and 96 kHz, including final-output measurements. Require these cases to reject the historical ×0.5 implementation. This is a separate test-only PR, not a production fix or a reason to relax bounds.

PR #29's `--filter-timing` matrix did not execute these pitch assertions; passing its message/silence checks did not validate the two stale paths. The corrections are now implemented on the separate `test/review-follow-ups` branch; see [validation and PR status](pr28-pr29-test-follow-up.md). Production pitch and DSP are unchanged.
