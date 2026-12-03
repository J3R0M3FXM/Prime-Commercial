# Unified Customer Profile and staff security views

The owner's phone screenshots showed a custom Admin identity card, three balance cards and contact summary above another complete Account profile, plus duplicate account headers and a Done footer. Customer Profile now embeds the actual shared Account view as its primary content. Its original membership card, tier/progress, Overview, Points & Credits, Referrals and Recent Orders remain shared with customer Account. The redundant custom summary, overview toggle, nested heading/footer and unused summary CSS are removed.

Staff profiles add two tabs in a two-column, wrapping layout: Devices & Flags and Staff Tools. Device history is fetched only when the staff opens the security tab and remains scoped to the selected customer. Recorded flag reasons are grouped with supporting session dates, review scores and session references. Staff can inspect registration status, fingerprint/installation details, sessions, network/location evidence, correlated events and shared-installation signals. Earlier capture records retain their separate grouping and now show a capture timeline rather than only the latest capture. These signals remain for review; neither fingerprint matches nor scores become automatic bans or identity claims.

Staff Tools preserves compensation, confirmed correction actions, append-only account changes, the extended Store Credit audit and full staff order register. These audit views remain available beyond the customer's recent-order and mixed points/credit timeline. A confirmed compensation refreshes the shared account balance while retaining the active staff tab. Customer transfer/conversion actions remain hidden when viewing another account as staff. Back returns to the customer list; profile refresh and account retry remain available. A failed detail refresh retains the last complete dossier and displays the error, rather than silently replacing device evidence with the summary-only list row.

The portrait container keeps one page scroller and six staff tabs wrap into two columns. Shared Account typography uses Lato Condensed/Lato content and regular Roboto Condensed headings. The standard customer Account keeps its original four tabs and self-service behavior.

Rendered integration checks use the actual Account, staff dossier and compensation components. They cover one identity card without the old duplicated blocks or nested heading/footer, six staff tabs, lazy customer-scoped security requests, flag details and capture timelines, extended records, compensation-triggered balance refresh, staff write restrictions and customer-list recovery. Existing device, Account, credit, portrait and authorization regressions remain part of the release gate.

Android target: 1.4.2, versionCode 8. Validate and package the exact Sandbox dist, retain the prior signing certificate, launcher PNGs, native Java/manifest/resources and plugin registrations, then promote to Checkout. Physical appearance of the new layout and on-device touch behavior are not proven by jsdom; the owner-provided screenshots establish the original issue, not the final device result. No customer financial changes or messages are sent by the fixture tests.

## Sandbox validation result

The full `npm run validate:miniapp` passed all 79 local root regressions, production TypeScript, backend syntax, Worker checks, CORS policy regression and the 2,411-module production build. Capacitor synchronized the existing four Android plugins; only the intended app version changed in tracked Android files.

Validated dist: 120 files. Root SHA-256: `8899308a7028a17abc46c441d910dc0069b58983af94d5b3ae897429cf622d90`.

APK build succeeded in 2m 11s. All 120 bundled dist files match the validated release byte for byte; the previous certificate, 15 launcher PNGs, 28 application class descriptors, 63 recorded source/resource hashes and plugin registrations are preserved. APK SHA-256: `d47857e722f5241e727d81fe23257da395e9f20ff9b89508fd0c636d0f2d52ea`. Delivered to `/storage/emulated/0/Download/PRIME-Admin-Mobile-v1.4.2.apk`.
