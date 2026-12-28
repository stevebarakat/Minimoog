# Phase 9B — policy, configuration and metadata

Implemented from main **`5193bb8`**, merged PR #42, on 2026-12-28. **Phase 9A is complete** following the maintainer-supplied independent approval of **`29080f7`**. Raw independent reviewer artifacts were not supplied; the Phase 9A report retains repository measurements separately. Phase 9B is implemented and awaiting independent review. Manual release qualification remains open.

## Policy authority and enforcement

| Surface | Existing problem | Current responsibility |
| --- | --- | --- |
| `vercel.json` | Allowed JavaScript eval/inline scripts and arbitrary frame ancestors. | Sole production HTTP policy authority. Same-origin code plus `wasm-unsafe-eval`, same-origin workers/manifest, `frame-ancestors 'none'`. Existing analytics/font/media sources and permission policy retained. |
| `index.html` | A second CSP meta, with development socket/eval permissions; `frame-ancestors` does not work in meta. | No CSP meta and no nonce scaffold. Production enforcement is HTTP-only. |
| `vite-security-plugin.ts` | Repeated a separate permissive policy; transformed production HTML with development grants and a reused nonce not authorized by its policy. | Sets exactly one HTTP policy. Production preview reads the hosting authority. Development differs only for HMR `ws:`/`wss:` and HTTP use (no HTTPS upgrading); it also forbids JavaScript eval/inline scripts. No HTML policy/nonce injection. |
| `security.config.ts` | Node-imported configuration carried unused browser DOM/Trusted Types and nonce utilities, plus mismatched header types. Only the Vite plugin imported it. | Small Node-only adapter importing the authoritative hosting JSON. No browser side effects, invented sanitization API or ineffective nonce. |
| `.htaccess` | A separately authored CSP/Trusted Types variant and conflicting cross-origin settings. | Generated Apache adapter for the same production headers, checked for exact drift by `check:security`; regenerate with `sync:security`. Apache and Vercel are alternate hosts, not additional policies on one response. |

`X-Frame-Options: DENY` agrees with `frame-ancestors 'none'` as a legacy-client compatibility header, not another CSP. No documented embedding consumer was found in the scoped source/documentation trace. The instrument is a standalone page; framing, including same-origin framing, is intentionally denied. No new embedding allowlist or wildcard is introduced.

Styles retain `unsafe-inline` because React controls and panel positions use inline styles. Script evaluation does not: neither JavaScript `unsafe-eval` nor inline-script permission is present in production or current development. `wasm-unsafe-eval` permits the existing compiled filter without granting JavaScript string evaluation. Worker scripts and manifest stay same-origin. Existing Google/Vercel analytics source allowances are preserved; this is not an analytics/dependency audit. Vite preview cannot supply the platform's `/_vercel/insights` endpoint and may report its usual local 404/MIME diagnostic; that is not an app CSP violation.

Microphone and MIDI are not denied in Permissions-Policy. CSP does not grant hardware access: browser consent, existing external-input-off defaults and MIDI ownership remain unchanged. Cross-origin settings match existing Vercel production; no new isolation/SAB requirement is imposed. No DSP, WASM binary, worklet behavior, note ownership, preset or interaction architecture changes.

### Compatibility and deployment

[MDN script-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src) distinguishes Wasm compilation from JavaScript eval. [MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/http/headers/Content-Security-Policy.json), checked on 2026-12-28, records `wasm-unsafe-eval` support from Chromium/Edge 97, Firefox 102 and Safari/iOS 16. Older revisions are outside this policy's verified WASM compatibility boundary; no global `unsafe-eval` fallback is shipped to accommodate them. Current Firefox/Safari still require manual release verification. Do not infer a browser-qualified release from compatibility data alone.

[`frame-ancestors` requires an HTTP header](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors); a meta copy does not enforce it. [Worker loading](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/worker-src) is explicitly permitted from the app origin. Production retains HTTPS upgrading; local development omits it instead of weakening the production policy. Production preview uses the full production header. Test loopback HTTP with Chromium; use HTTPS for browser/platform combinations that upgrade loopback requests.

Deploy `vercel.json` with the static build. Alternative Apache hosting must apply the generated root `.htaccess` at the site/document-root configuration boundary; do not precache a server configuration file as a public app asset. Applying an additional hosting dashboard CSP would create a second authority and must be reconciled. Do not add a compensating CSP meta or per-client JavaScript eval fallback.

The existing service worker may continue serving its old cached HTML/policy until the user accepts the update. This preserves the existing offline/update contract; new headers cannot retrospectively replace an old cached response. New cached HTML carries the new response policy. No forced activation, cache purge or settings reset is added.

## Configuration type checking

The original `tsc -p tsconfig.node.json --noEmit` failed with **11 errors**: mismatched security-header fields, DOM globals in a Node-only import, an unused middleware request parameter and possibly missing Rollup asset names. They are resolved by the policy adapter above, `_req`, and a real optional-name fallback preserving valid asset routing. JSON module resolution is enabled for the hosting import. No DOM library, cast, non-null assertion or suppression is added to hide the errors; configuration is not broadly restructured.

`npm run typecheck:config` runs in the production build and CI. CI also runs `check:security`, which checks independent policy restrictions, generated Apache parity, absent meta/nonce enforcement and actual Vite plugin header behavior. The generated metadata check runs after the production build.

## Metadata and installation

The canonical and OG URL is **https://www.minimoog.app/**. OG/Twitter images use the absolute URL to the existing screenshot. Manifest icon declarations now match the original **513×513 PNG**; screenshot metadata matches the original **1645×936 WebP**. The existing assets are unchanged: no icon resizing, rebranding or visual replacement. Existing `any maskable` purpose, name/short name, scope, start URL and standalone identity remain. Chromium installability is checked; mask rendering and platform installation UI remain manual release work.

The obsolete Play C4 shortcut is removed. A useful noscript paragraph explains that JavaScript/Web Audio are needed and how to recover. No synth UI or mobile instrument is added. Metadata tests decode dimensions/MIME signatures from actual PNG/WebP bytes and validate generated HTML, rather than trusting filenames or declarations.

## Verification and retained evidence

The complete gate covers **1,344 application tests / 80 files**, application/test/configuration TypeScript, ESLint, CSS lint, production build, **179 DSP/runtime checks**, pinned reproducible WASM comparison, source/license distribution validation, **ten audio/offline checks**, **four security-policy checks** and **three generated metadata checks**. No static audio baseline was regenerated.

Native production verification uses actual HTTP headers and Chromium 143.0.7499.4. At **44.1/48/96 kHz**, the actual WASM worklet becomes ready and produces finite filtered output; low cutoff attenuates output relative to high cutoff, rejecting a silent/pass-through substitute. An allowed external same-origin test fixture proves JavaScript string evaluation and injected inline scripts are blocked. The fixture runs as page code, rather than relying on a debugger evaluation that could bypass CSP. App startup/audio have no CSP violations before intentional probes. Cached HTML retains the exact policy, and manifest decoding/installability succeeds with the original icon. A separate real HTTP parent verifies framing refusal. JavaScript-disabled DOM inspection verifies a visible noscript fallback.

Current-main and legacy pre-PR #7 worker upgrade fixtures apply their actual old/new policy headers. Verification rejects a partial installation, preserves the old active worker, accepts the next complete update, checks both old windows reload, and measures filtered audio while network-offline with the new cached HTML/CSP. This metadata-only release can retain the same synthesizer JS filename, so replacement is proven by retiring the old document marker and checking new metadata, rather than assuming the audio bundle must change. The production worker algorithm is unchanged.

[Production browser evidence](phase-9b-native.json): five native cases pass, including all three actual rates, frame denial and visible noscript. All three rates report zero Chromium installability errors for the unchanged 513 px icon. [Current/legacy offline evidence](phase-9b-offline-upgrade.json): both paths pass, including rejected failed installs, accepted two-window reloads, filtered audio while offline and the exact new policy on cached index.html. [Development evidence](phase-9b-development-native.json): the existing power-policy MIDI/audio scenario passes at actual 48 kHz under the HMR-only development differences. These tests simulate MIDI/permission availability; physical microphone/MIDI consent remains manual.

Reproduction uses an isolated Chromium debugging profile, a production preview on port 5224 and a Vite server on 5225:

```sh
npm run build
npm run check:security
npm run check:metadata
VOICE_APP_URL=http://127.0.0.1:5224 node scripts/phase9b-production.check.mjs /tmp/phase9b-native.json
SECURITY_CHECK=1 python3 scripts/filter-upgrade-server.py /path/to/built-main-baseline 5260
# In another terminal (the historical version defaults to the fixture SHA-256 prefix):
SECURITY_CHECK=1 UPGRADE_PORTS=5260,5261 VOICE_BROWSER_URL=http://127.0.0.1:9271 node scripts/filter-upgrade-browser.check.mjs /tmp/phase9b-upgrade.json
```

The [actual Git-created preview response evidence](phase-9b-deployed-preview.json) verifies implementation commit `cbd049b` on a READY Vercel preview. Authenticated fetches returned HTTP 200 for `/`, `/manifest.json` and `/sw.js`. The root and worker carry the exact authoritative production CSP; the root has no CSP meta and has the canonical/social metadata, and the manifest exactly matches the committed declaration. Deployment protection was unchanged and temporary access credentials are omitted. This is remote HTTP/metadata evidence; the rendered audio and offline upgrade checks above use local production builds. Production was not promoted. The subsequent evidence-only commit does not change public assets or runtime configuration.

Browser fixtures must run sequentially; the upgrade harness now owns its tab instead of selecting another test's first tab. No general recorder/readiness redesign was undertaken.

## Remaining release requirements

Physical microphone/MIDI consent and hardware, Firefox/Safari, physical tablet/touch, VoiceOver/NVDA, listening/custom LO, MIDI error-strip layout, remaining mutation gaps and all deferred DSP/timing/sonic work remain open. The comprehensive unused-code/dependency/asset audit is still a separate later task. This PR does not implement any of them or make a production release.
