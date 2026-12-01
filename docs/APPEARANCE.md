# Appearance

The shared header's Appearance button offers Automatic, Light and Dark. Preferences persist on the current device and origin; they do not affect another customer's session.

Automatic uses Telegram's current light/dark scheme and exposed background, text, hint, link and button colors in the Mini App. Telegram theme changes update an open app. Telegram does not expose a customer's chat wallpaper to Mini Apps, so custom chat photos, patterns and animations cannot be copied. Explicit Light/Dark choices use the PRIME palette.

In the Admin APK, Automatic uses Android's actual night-mode configuration through PrimeAppearance, including configuration changes and resume. This avoids relying on a WebView's sometimes independent prefers-color-scheme result. Explicit preferences also update native system-bar appearance. Other browser contexts use prefers-color-scheme. A storage failure still applies the selected appearance for the current session and is reported in the selector.

Authored CSS and generated Tailwind utility colors receive semantic overrides at build time. Original light colors remain fallbacks. Shared variables apply to body-mounted dialogs and lazy module styles. Product/media images, QR codes, canvas documents, map tiles and vendor map styles retain their original pixels. Print media resets generated overrides to original colors; generated invoices and thermal slips remain black on white. The portrait container remains 430 px maximum.

`test-appearance.mjs` exercises Telegram changes, native system events, explicit preference precedence, persistence failures, contrast checks, dialog focus/closing, CSS transformations and preservation of print/media/map values. The full release gate includes this test and the destination bulletin rendering/lifecycle tests. These automated DOM checks are not a substitute for an installed-device visual acceptance pass.

# Active Weather Bulletin

The delivery bulletin appears only after the selected destination has a currently effective, unexpired weather advisory. Warehouse-only advisories, road-only reports, empty results, loading and provider failures do not open this panel. Applicable road reports remain available inside an active destination bulletin. Expired bulletins disappear without another search; destination changes clear old results and late responses cannot replace the current destination's result. Advisory availability never blocks checkout.

## Brand contrast and Android system bars

Dark Mode recolors only the transparent header and splash-footer brand marks to white through a scoped CSS filter. It removes the header's light backing rectangle, leaving source images, Light Mode, product media, illustration artwork and print assets unchanged.

The native controller synchronizes Capacitor SystemBars' remembered icon style before applying the PRIME background. Android 15/16 enforce transparent bars, so PrimeAppearance paints the decor, window and WebView backing surfaces, controls icon appearance through WindowInsetsControllerCompat, and disables platform contrast scrims. Lifecycle restoration runs after core plugin callbacks; existing inset and keyboard handling are preserved. Legacy color setters remain limited to Android versions where they work.

The appearance test verifies the actual stylesheet cascade for the logos and the ordering of core icon updates before native background painting. The native behavioral regression compiles the real plugin against an Android 36 contract fixture whose legacy setters deliberately do not paint, exercising dark/light transitions, lifecycle resets, invalid input and legacy Android behavior. The APK build additionally compiles against the installed Android SDK.
