# Direct Mini App startup

The Secretary ORDER NOW URL is `https://t.me/primenetworkphbot?startapp`; Main Mini App is enabled, and its URL was confirmed by the owner as `https://app8830494959.tgcloud.ai/`. The normal SHOP menu uses the same origin. A phone screenshot showed Telegram's native loading placeholder on direct launch. Public HTML and all 25 JS/CSS/worker assets matched the validated release.

The previous entry only called Telegram `ready()` from Shopfront's authentication effect after React's main module had loaded and mounted. A delayed or failed bundle could therefore leave no visible recovery surface during launch. That weakness is confirmed in source; the precise cause of the reported phone failure was not observable from the screenshot alone.

`index.html` now contains a compact, portrait loading surface and loads `public/prime-bootstrap.js` before the application module. Once that surface is present, the bootstrap calls Telegram `ready()` to reveal it before the main bundle is ready. It retries for a late bridge, reports entry-script failures with a Retry button, and exposes the same recovery after 30 seconds without a mount. Retry reloads the same URL; it does not erase session parameters, cart data or credentials. A root observer cancels timers/listeners once React replaces the startup surface. Ordinary image errors do not trigger the fallback.

Authentication, Telegram Serverless initialization, the 12-second startup capture, routing, shop/admin shell, and checkout authorization remain in their existing code. This is a web-only static release; the last validated native APK and its assets remain intact.

Validation: `node scripts/test-miniapp-bootstrap.mjs` exercises early ready before React, deferred bridge, mount cleanup, entry failure, bounded recovery, ignored image failures and preserved cart/auth state. Existing startup capture and storefront/cart startup regressions verify that this does not replace their behavior. Test the direct link on the affected phone after deployment; reaching the shop, or observing the visible recovery instead of the Telegram loader, must be recorded separately from automated results.

## Channel-inbox comparison and launch handoff

The owner confirmed the normal bot SHOP menu opens the shop, and the exact direct link also opens when tapped from Saved Messages. Both the bare `?startapp` link and explicit `?startapp=shop` failed from the channel conversation. The early startup change did not resolve that reported failure. These comparisons point to the channel launch context rather than a general shop outage; the exact Telegram client/server failure remains unobserved.

`/open-shop.html` is a minimal public launch handoff. It navigates to the fixed `tg://resolve?domain=primenetworkphbot&startapp=shop` destination from a separate web page, with an Open Shop link if the browser requires a user gesture. It does not accept a caller-provided destination, transfer credentials or change authentication. It uses existing local Lato/Roboto Condensed fonts and a 430px portrait layout. It is a candidate workaround, pending an affected-phone test from inside the channel inbox.

Test `https://app8830494959.tgcloud.ai/open-shop.html` from a message in the channel conversation. Confirm that it opens the shop, or that one tap on Open Shop does. Do not switch the Secretary button to this route until that real channel-context test succeeds. Existing saved ORDER NOW remains the explicit direct link in the meantime. Regression: `node scripts/test-shop-launch-handoff.mjs`.
