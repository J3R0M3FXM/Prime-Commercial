# System monitor and notification icon

Diagnostics uses the supplied phone screenshot as a reference, with 21 services in a full-width, portrait-only three-column directory. Compact rows use shared thin dividers, small icons and plain unwrapped status text, with no individual cards or status pills. Each service opens a native modal dialog with the current result, response time and latest completed check time. Close, Escape/Back and backdrop dismissal are supported. Existing API configuration forms remain available.

Checks start on entry and refresh every 15 seconds while the page is visible. Hidden pages pause polling; leaving Diagnostics removes the timer and visibility listener. An in-flight guard prevents overlapping cycles, and generation checks prevent a retired screen from publishing results. A complete snapshot replaces the previous snapshot without clearing cards. Shared endpoint results are cached within each cycle, limiting duplicate calls.

D1 and KV health probes perform SELECT/read operations only. Scheduler health uses its last completed collection timestamp, with a three-minute freshness window. Configuration-only probes explicitly say Configured rather than Online; they do not perform OCR scans, delivery quotes, uploads, SMS forwarding or customer fingerprint collection. Domain probes verify the actual authentication/gateway/media hosts. Diagnostics does not send Telegram messages or test other users' authentication sessions.

Android's notification small icon is a white globe vector on transparency. The background service, activity alerts, Capacitor local notifications and Firebase default icon all reference it. Launcher artwork and background-service behavior remain unchanged. The APK must be installed before the native icon changes on a phone; physical Bluetooth/notification verification is not performed by these automated checks.

Validation includes the workspace UI regression (21 cards, details/Close, 15-second refresh, hidden-page pause, cleanup and denied authentication), read-only health success/failure tests, native gateway regression, Mini App typecheck/build, and delivery-slip/order/invoice/portrait regressions. Exact release dist and native feature preservation are verified before promotion.

The phone screenshot review removed the nested rounded surfaces, excessive fixed label height and stacked card padding. Diagnostics uses 4px outer side padding, 88px minimum cell height and 21px icons; detail dialogs and tabs have square corners. The portrait 430px maximum remains enforced.
