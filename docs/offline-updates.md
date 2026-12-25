# Offline use and updates

A production build saves a complete release before marking it ready for offline use. This includes the HTML, JavaScript (including lazy chunks), styles, fonts, images, worklets, WASM filter, impulse response and filter license/source files. Each precache request checks the expected file integrity. If any download fails, installation fails and the existing release stays active.

Audio URLs retain their content versions. Each release has a separate cache. Navigation to the app root (including shared settings in the query string) uses that release's saved HTML. Other listed assets use exact URL matching. Unlisted URLs and external requests pass through without being cached.

An updated worker waits while the old app is open. The app checks for updates on registration, when it comes back online, and when its window becomes visible. After downloading an update it offers **Update and reload**. Accepting updates the worker and reloads controlled windows running the new update flow, interrupting audio. Closing every window also allows a waiting update to activate. The previous release cache is retained for transition requests; older release caches and the three legacy Minimoog caches are removed on activation. Other applications' caches are left alone.

Offline readiness is confirmed by the new worker, rather than inferred from the presence of a legacy worker. Browser storage eviction or clearing site data can remove offline availability. First-time use needs an internet connection. Analytics and external links require a network.

## Automated checks

Run `npm run test:run`, `npm run typecheck:tests`, `npm run lint`, `npm run lint:css:check`, then `npm run build` and `npm run check:audio-assets`. The last check reads the generated production worker and exercises its handlers against simulated Cache Storage and network responses; it does not replace browser verification.

## Verification status

The maintainer reported completing the browser verification checklist below before the phase 3 commit. Browser versions and individual run logs were not recorded. Automated results are recorded in the commit description.

For the subsequent phase 4 changes, Chrome offline reload was observed serving versioned filter assets from the worker. The maintainer subsequently reported a changed-build update with an offline note sounding correct, followed by a clean-build update that visibly reloaded both open windows. Other phase 4 verification gaps remain; see [phase 4 browser results](audio-graph-readiness.md#browser-verification-results).

## Browser verification before release

Use a production build with `npm run build` and `npm run preview`. Keep the preview origin (normally `http://localhost:4173`) separate from the development server: development does not register a worker. Use the browser's offline network option, not merely the service-worker bypass option.

1. **First visit:** start with cleared site data on the preview origin. Open the app online and wait for **Ready to use offline**. Confirm a worker controls the page and a `minimoog-release-…` cache contains HTML, JS, fonts and versioned audio URLs.
2. **Offline cold load:** go offline and reload. Power on and play notes; check both noise types, filter, delay and reverb. Open an unvisited lazy UI panel and a shared settings URL. Check for failed local asset requests. Also close and reopen the installed app while disconnected.
3. **Update:** go online again and leave two app windows open. Build a new release and return to the app (or use DevTools' service-worker Update control). Confirm **Update and reload** appears only once the worker is installed/waiting. Keep playing before accepting; the current release should remain usable. Accept, confirm both windows reload once, then repeat the offline cold-load check.
4. **Failed update:** on a test deployment, make one required asset unavailable or return incorrect bytes during installation. Confirm the update fails, no update button appears for that failed release, and the previous release still opens offline. Restore the asset and check that a subsequent update succeeds.
5. **Legacy migration:** on a staging origin, first install the committed legacy release and populate its caches. Deploy the new build to the same origin without clearing data. Open online, accept the waiting update if offered, and verify that legacy caches disappear and offline audio works. Close/reopen older app windows as well: legacy app code does not contain the new controller-change reload handler.
6. Repeat the important paths in Chrome/Edge, Firefox and Safari where supported, including an installed standalone window. Confirm microphone tracks stop on switch-off and power-off. Check first-note startup separately: the deferred audio-graph readiness issue is outside this change.

Keep `/sw.js` at its stable URL in deployments. Serve it with revalidation (not an immutable long-lived cache policy). Deploy the complete build together; an update that encounters mixed release files will fail integrity checks and retain the previous offline release.
