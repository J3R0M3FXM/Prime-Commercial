# Equalizer

Lightweight native Android equalizer with:

- 100 selectable presets
- five-band equalizer and pre-amp gain
- optional hard-limit clipping protection
- playback detection and boot autostart
- foreground service and volume-level analysis
- high-priority global output effect where Android permits it

Run the `Build Equalizer APK` GitHub Action to produce `app-release.apk` as an artifact. The local Termux host cannot package this project because its Android Gradle resource linker is x86-only; the workflow builds on a standard Linux runner.

Android does not expose a public API that lets one app guarantee overriding every other app's private DSP chain. Crossfade and gapless playback likewise belong to the media player, not the global equalizer effect, so those settings require an in-app player or player-specific integration and are not falsely exposed here.
