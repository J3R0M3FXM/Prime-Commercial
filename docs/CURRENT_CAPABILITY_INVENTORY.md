# Current capability inventory — 1 December 2026

The production Mini App and native Admin share the implemented storefront, checkout, Orders, POS, Customers/Visitors, Inventory/Products, Warehouses/Couriers, Payments/Charges/Promos, Assets/Media, Secretary, Support and System modules. TGCloud contains 100 modules; the native runtime permits all 57 deployed feature endpoints. Earlier migration inventories are historical records, not current deployment status.

## Supported payment flows

Manual transfer, static QR and secured HTTPS links provide instructions and accept evidence for staff review. OCR, SMS matching and returning from a provider link do not confirm settlement. API and crypto setup are unavailable in the new-method editor because no provider-specific verified settlement adapter is configured. Existing legacy configurations and server-side credentials are retained; unsupported methods cannot be activated, published to checkout or used to start a payment session. Implementing a provider adapter requires its verified webhook contract, credentials, replay protection and settlement validation; this release does not claim that such an adapter exists.

## Release checks

Run `npm run validate:miniapp` in Sandbox. It inventories every local root regression, explicitly excludes three credentialed live scripts, checks backend syntax and TypeScript, runs financial/authorization/UI/Worker/SMS tests and builds production dist. Pricing, spreadsheets, store status, payment policy and Android SMS queue migration are included. Delivery-quote option behavior and payment response shape are tested at runtime instead of being inferred from exact call spelling.

The order scheduler must use a published immutable `PRIME_AUTOMATION_REF` whose complete manifest matches the deployed dependency closure. Update source, manifest and release ref together after backend deployment; confirm a successful GitHub run. Never bypass checksum checks or publicize private runtime logs.

## Native release

The Admin APK packages exact validated dist rather than fetching the deployed UI. Web promotion alone does not update installed APKs. Version 1.4.17 / code 23 packages this release. Before distributing, compare every packaged web file, signing certificate, launcher artwork, native source/resources, plugin registrations and existing app classes against 1.4.16. Keep both APKs until device acceptance. Physical Telegram rendering, actual payment transfer, Bluetooth output and Android permissions require device checks and must not be described as automated E2E passes.
