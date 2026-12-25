# Aux Output (Effects)

The Output panel's **Aux Output (Effects)** rocker is the master bypass for the delay/reverb output. Each effect retains its own on/off switch and settings.

## Controls and routing

- `effectsEnabled` controls the master effects output; it defaults to true.
- `effectsVolume` controls its level on the 0–10 scale.
- `delay.enabled` and `reverb.enabled` select the individual effects independently.

Switching the master off mutes the combined wet output and restores unity dry gain. Switching it back on restores the selected effects at the current effects volume. It never writes to the individual enabled flags or their mix/time/feedback/tone settings. Edits to an effect while the master is off remain in effect when the master returns on.

The effects gain uses `(effectsVolume / 10)²` when enabled and zero when bypassed. The reverb mix hook owns dry gain, including master bypass, so two separate effects cannot overwrite the bypass level.

## Saved settings, presets and shared links

The master setting is persisted separately from the individual effects:

- Saved synth settings use `effectsEnabled`.
- Presets use optional `effects.enabled` alongside `effects.volume`, `effects.delay` and `effects.reverb`.
- Shared URLs use `effects_enabled` alongside the existing delay/reverb parameters.

Older settings, presets and links without the master flag load with effects output enabled. Existing patches retain the behavior selected by their individual effect switches.

## Separate backend aux state

The existing `auxOutput.enabled` / `auxOutput.volume` state and `useAuxOutput` hook are separate from this UI control. That hook currently attaches a gain node to the master node but does not connect it to an output destination. It does not implement the audible delay/reverb master bypass.

## Browser regression check

With delay on/reverb off, toggle Aux Output off and on: delay should return and reverb should stay off. Repeat with delay off/reverb on, both on and both off. While bypassed, change an effect's own switch and the effects volume, then enable the master again. Confirm the latest individual settings are used, dry sound remains audible while bypassed, and saved settings/shared URLs retain the master state. Phase 4 browser verification remains incomplete until these and its other pending checks are completed.
