# Appearance

The shared header's Appearance button offers Automatic, Light and Dark. Preferences persist on the current device and origin; they do not affect another customer's session.

Automatic uses Telegram's current light/dark scheme and exposed background, text, hint, link and button colors in the Mini App. Telegram theme changes update an open app. Telegram does not expose a customer's chat wallpaper to Mini Apps, so custom chat photos, patterns and animations cannot be copied. Explicit Light/Dark choices use the PRIME palette.

In the Admin APK, Automatic uses Android's actual night-mode configuration through PrimeAppearance, including configuration changes and resume. This avoids relying on a WebView's sometimes independent prefers-color-scheme result. Explicit preferences also update native system-bar appearance. Other browser contexts use prefers-color-scheme. A storage failure still applies the selected appearance for the current session and is reported in the selector.

Authored CSS and generated Tailwind utility colors receive semantic overrides at build time. Original light colors remain fallbacks. Shared variables apply to body-mounted dialogs and lazy module styles. Product/media images, QR codes, canvas documents, map tiles and vendor map styles retain their original pixels. Print media resets generated overrides to original colors; generated invoices and thermal slips remain black on white. The portrait container remains 430 px maximum.

`test-appearance.mjs` exercises Telegram changes, native system events, explicit preference precedence, persistence failures, contrast checks, dialog focus/closing, CSS transformations and preservation of print/media/map values. The full release gate includes this test and the destination bulletin rendering/lifecycle tests. These automated DOM checks are not a substitute for an installed-device visual acceptance pass.

# Active Weather Bulletin

The delivery bulletin appears only after the selected destination has a currently effective, unexpired weather advisory. Warehouse-only advisories, road-only reports, empty results, loading and provider failures do not open this panel. Applicable road reports remain available inside an active destination bulletin. Expired bulletins disappear without another search; destination changes clear old results and late responses cannot replace the current destination's result. Advisory availability never blocks checkout.
