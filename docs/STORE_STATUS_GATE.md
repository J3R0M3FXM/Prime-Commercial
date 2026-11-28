# Store status gate

The Admin Command Center has an authenticated Store Status switch. The authoritative value is persisted in the existing `system_settings` table under `store_accepting_orders`; no schema migration is required. Existing stores default to open until explicitly closed. Only a strict boolean is accepted by the Admin write endpoint.

The shopfront shows `STORE IS OPEN | ACCEPTING ORDERS` in green or `STORE IS CLOSED | NOT ACCEPTING ORDERS` in red, directly below its live clock. It refreshes every 15 seconds while visible, on focus/return, and immediately before entering checkout. Loading or unavailable status disables checkout and exposes a retry action. Browsing, product selection, and cart editing remain available. A detected closure dismisses checkout without clearing cart items or the saved checkout draft.

Customer payment-session creation and new checkout operations independently enforce the same authoritative setting before writes. Previously created checkout operations and completed-order recovery retain their existing idempotency behavior. Existing order views and payment-proof workflows are not disabled by the status switch. POS does not read or enforce this setting and continues accepting sales in both states.

Native Admin access includes the two new endpoints in the gateway allowlist and the signed read dispatcher. Existing authentication, native plugins, icons, notifications, printing, batching, and all other modules are retained.

Validation: store-status backend regression (authorization, boolean validation, persistence, closed payment/order rejection before writes, completed-order recovery, POS exclusion); storefront/cart UI regression (add while closed, preserved cart, closure on click, close/reopen, unavailable status, active checkout closure); Admin switch UI success/failure and existing module routes; checkout safety/idempotency; POS UI; native signed runtime; portrait contracts; production typecheck/build. Native APK verification compares signing certificate, bundled web assets, existing plugins, launcher icons and native app classes. Physical phone and Bluetooth hardware testing are not performed by these checks.
