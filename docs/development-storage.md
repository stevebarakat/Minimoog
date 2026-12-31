# Development storage behavior

Development and production share the same validated settings and URL boundaries.
Storage is best effort: unavailable/denied storage must not crash the instrument,
but edits cannot be promised to survive reload when persistence fails.

## Separate records

| Key | Role |
| --- | --- |
| `minimoog:synth-settings` | Bare JSON persistent synth settings, validated field by field |
| `minimoog:options` | Four boolean preferences with existing defaults |
| `minimoog:effects-open` | Validated known open-panel identifiers |
| `minimoog:effects-positions` | Validated panel coordinates, separate from synth settings |
| `lastLoadedPresetId` | Known originating preset ID as display metadata, never another patch snapshot |

`typedStorage.ts` contains failures and repairs malformed leaves while preserving
valid siblings. Synth settings are validated through `settingsContract.ts` and
`settingsPrimitives.ts`; preferences and panel records use `uiSettingsContract.ts`.
Unknown/runtime fields cannot enter persisted synth state. Microphone consent is
not restored: External Input starts off. Preset origin remains after sound edits;
Active/Modified is derived from the existing validated partial-preset matcher.
URL application and corrupted-settings recovery retain their identity boundaries.

## Durable shared links

The toolbar's **Save Settings** control copies a validated version-1 URL for the
current patch, including current edits. It does not change the displayed URL.
`saveStateToURL` validates unknown input before formatting; `copyURLToClipboard`
is the application's explicit sharing path. `updateURLWithState` remains an
unused compatibility helper; it is not the application's navigation lifecycle.
Its removal was not approved by the maintenance inventory.

`decodeURLSettings` distinguishes version 0 (including missing `v`) and version 1.
Legacy group gates, missing-field defaults and field-specific invalid-value
fallbacks remain compatibility behavior. Numeric tokens must be complete, finite,
within the field's domain and at most 64 characters; valid zero, false, fractions,
signs and scientific notation are preserved. Unsupported versions do not apply an
untrusted patch or overwrite saved settings.

`useURLSync` applies a supported link on fresh navigation and marks that exact
history entry/URL identity only after application. Reload, app-update reload and
Back to a consumed entry preserve valid saved edits. Fresh navigation/new-tab
opening of the original link applies the original patch. If a consumed link has
no usable saved patch, the link is recovered rather than silently replaced by the
startup preset. History failure and persistence failure produce accurate warnings;
mount-local guards cannot promise cross-document durability without working
history and storage.

There is **no ten-second clearing timer and no CountdownToast**. The link stays in
the address bar. Shared-patch status explains original-versus-saved edits through
the floating notification system; its recovery action remains available behind the
bell after the card expires. **Open without this link** removes the link without
clearing saved synth settings, preferences, panel layout or unrelated storage.

## Parameter domains and defaults

Use the authoritative settings descriptors rather than copying a handwritten URL
inventory. Oscillator frequency parameters are knob values (supported −12…+12),
not absolute Hz. `square` is an LFO waveform; serialized oscillators use `triangle`,
`tri_saw`, `sawtooth`, `rev_saw`, `pulse1`, `pulse2`, `pulse3`. Delay time is a 0…10
control value, distinct from physical seconds. Canonical-state, configured startup
preset and legacy URL defaults intentionally differ. Runtime context/note state,
preferences, panel layout and preset identity are not part of a shared patch.
External Input remains off until explicit consent and enablement.

## Verification

Use the retained settings, URL-review, boundary and preset-origin suites, plus
`notification-actions.check.mjs` for repeated explicit clipboard/microphone
failures. Check fresh navigation → edit → reload, Back/recovery, unsupported
versions, denied storage, valid zero/false/fractional values, modified origin
reload and separate panel/preferences persistence. No executable preset import is
supported. Browser URL-length limits still apply; links are not unlimited storage.

The Phase 7 reports preserve historical implementation and review evidence:
[proposal](reviews/settings-validation-proposal.md),
[A](reviews/settings-validation-a-implementation.md),
[B](reviews/settings-validation-b-implementation.md),
[C](reviews/settings-validation-c-implementation.md).
