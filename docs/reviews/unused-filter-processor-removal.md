# Unused Huovilainen processor removal

Historical PR #35 record: PR #36 subsequently renamed the retained optimized implementation to `huovilainen-worklet-processor.js`, preserving the optimized registered identifier. It did not restore the deleted basic implementation.

Baseline: latest main `62656c9`, merged PR #34; Phase 5 complete following the maintainer's independent approval. This is a focused distribution/maintenance change, not Phase 6 DSP implementation.

## Consumer trace and compatibility

Repository-wide searches for the old filename and registered processor name cover hidden tracked configuration, source, tests, build scripts, public assets, README/documentation and review evidence. `src/utils/audioAssets.ts` selects only the optimized URL; `src/utils/filterSingleton.ts` constructs only `huovilainen-worklet-processor-optimized`. Initialization rejects on failure; there is no non-optimized fallback. No other runtime registration or caller was found.

The integration guide and Moog implementation guide contained stale examples pointing to the basic file (the former even called the basic URL optimized). These are corrected to the retained module and matching registered name. No named external consumer, supported external integration or compatibility guarantee for the removed path was found. This is a repository/documentation finding, not proof that no private consumer exists. Anyone copying the old examples must update both URL and processor name; the removed asset is not replaced with an alias. Historical review records intentionally retain references to the former two-processor distribution.

Build discovery in `vite-audio-assets-plugin.ts` enumerates public files and generates content hashes, runtime asset metadata and complete-release service-worker manifests. Deletion therefore removes both raw and versioned precache entries on rebuild; no handwritten manifest or service-worker behavior needs changing. `SHA256SUMS` covers C, WASM and build script only; all three are unchanged. Distribution validation now requires only the retained interface and still compares the entire published tree byte-for-byte with corresponding public assets.

## Coverage and licensing

Removed one duplicate real-WASM smoke test and three duplicate sample-rate/protocol cases for the deleted processor. Every equivalent case already runs on the retained optimized processor. Initialization acknowledgement is now unconditional in its smoke case. Readiness failure, late initialization cleanup, supported legacy/current protocols, sample clock, contour composition, finite output and static baseline tests remain. A file inventory assertion prevents accidentally shipping a second processor.

The optimized executable, C source, WASM, build script, checksums, root/deployed notices and license texts are unchanged. LGPL-2.1-or-later upstream copyright, attribution, dated PR #29 modification record, corresponding source, Emscripten build instructions and MIT application/worklet assignment remain distributed. The notice page already links only the optimized interface. No baseline audio is regenerated.

## Offline upgrade

Existing tests verify complete manifest/integrity installation, failed-install rollback, previous-release retention, offline navigation/audio, explicit activation and legacy-worker versioned WASM bypass. The additional removal-specific upgrade test seeds the previous release with the obsolete processor, installs/activates the new release, verifies the current cache excludes it while the previous cache remains intact, then fetches the retained versioned processor offline and compares exact bytes. Thus an obsolete cached file does not become a runtime fallback or a required new-release download. This is automated service-worker VM verification, not a claimed manual installed-PWA/browser upgrade pass.

## Deferred review findings

The maintainer supplied the independent review finding that separate per-owner `AudioContext.currentTime` reads during one note event can produce **128–256-frame oscillator glide-start offsets**. Treat this as **Medium, non-blocking scheduling precision**, not a new defect reproduced by this cleanup. `useEnvelopes` invokes oscillator attacks sequentially, and `VoiceFrequency` reads its own current time. Proposed separate correction: capture one authoritative event timestamp and pass it through existing pitch/envelope owners, preserving deadlines and ownership. The reproduction to retain is per-oscillator start timestamps for the same note/handover across render-quantum boundaries, with actual sample rate and frame deltas. Raw independent-review instrumentation/results were not present in repository evidence or the GitHub PR #34 comments/review endpoints consulted here; the 128–256-frame observation is attributed to the supplied review, not invented new measurement evidence.

Also recorded as explicit non-blocking tasks: intermittent native filter-composition threshold at 96 kHz (retain failed phase/ratio and bound before adjustment); missing competing-cutoff-writer regression in `useFilterParameters.ts`; PR #25 listener cleanup/retry/reset/late rejection coverage, memo identity and single-instrument store assumptions. No scheduling, threshold or production correction here.

Space Mod, Dream Pad and Watery Lead listening checks move to Release testing. Physical MIDI, Firefox/Safari and custom LO listening remain unchecked. A later **read-only unused-file/dead-code/dependency/asset audit** is required before final release qualification; this narrow consumer trace is not that audit.

## Verification

Complete gate: **1,057 application tests / 67 files**, **82 DSP/runtime checks**, **seven audio/offline checks**, ESLint, Stylelint, app/test types, production build, byte-for-byte Emscripten 4.0.14 WASM rebuild and source/license/distribution validation pass. Four removed duplicate cases explain 86 → 82; retained DSP coverage and all numerical tolerances are unchanged.

Commands: `npm run lint`, `npm run lint:css:check`, `npm run typecheck:tests`, `npm run test:run`, `npm run check:filters`, `npm run test:filters`, `npm run build` (includes app types), `node scripts/check-filter-distribution.mjs`, `npm run check:audio-assets`.

Native production verification uses the freshly rebuilt app preview, existing `scripts/midi-readiness.check.mjs`, simulated MIDI ports and muted test output. The earlier attempt to use `voice-app.check.mjs` on preview failed its source-import lookup before audio initialization; that driver requires Vite source modules and is excluded from production results. No harness redesign was performed.

Native result: **24/24 production scenarios pass at actual 44.1/48/96 kHz**, with **126 rendered assertions + 24 publication assertions**. [Retained native measurements](unused-filter-processor-native.json). Reproduce with an isolated Chromium CDP endpoint in `VOICE_BROWSER_URL` and `VOICE_APP_URL=http://localhost:5193 node scripts/midi-readiness.check.mjs /tmp/remove-production-midi.json` against `npm run preview -- --host 127.0.0.1 --port 5193`. Output is muted by the existing test instrumentation; this is not a listening result.

The retained optimized processor is byte-identical to merged main, SHA-256 `2181e36cca19d782bc17abd0fc68053c6f95378e7cb2bfac8c3fd9ff47cdaae4`. The only public executable file change is deletion of the unused processor.


### Subsequent independent review after PR #35

The maintainer reports confirmed shared-timestamp scheduling error: approximately **1% of rapid production glide notes started 128 frames apart**, transient pitch differences reached **about four cents**, and final pitch was exact. This supersedes the earlier unresolved-measurement-only classification of OSC3 handback risk; a shared note-event timestamp is the proposed separate correction. Do not attribute every historical trace to this cause without retained captures. No oscillator scheduling change is included in the filter sample-rate proposal.

The independent review also observed a **96 kHz native filter-composition attack-phase ratio of 1.008 in one of seven runs**, failing the required 2% difference. Preserve the threshold and investigate capture/response behavior; no automatic relaxation or claim of a proven contour defect. Chromium offline upgrades succeeded from both then-current main and the legacy pre-PR #7 service worker. These are maintainer-supplied independent-review results, not new runs in this documentation task; exact browser version/rate trace artifacts were not supplied here. Manual listening, physical MIDI and Firefox/Safari remain open. See [Phase 6 proposal](filter-sample-rate-proposal.md).
