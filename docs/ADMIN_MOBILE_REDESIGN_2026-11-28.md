# Admin mobile workspace redesign - 2026-11-28

The shared Admin UI is redesigned for the existing 430px portrait shell and the bundled Android app. The layout uses a vertically scrolling workspace, consistent white cards on a cool neutral canvas, navy primary actions, regular Roboto Condensed headings, Lato Condensed/Lato content, compact fields and visible focus states. The customer storefront is outside this redesign scope.

## Module and submodule review

| Module | Reviewed surfaces and changes |
| --- | --- |
| Orders | Register, search/filter/pagination, status tabs, receipt and customer/delivery/device details, edit form and workflow actions. Wrapping two-column tabs, neutral utility actions and retained semantic workflow colors. |
| POS | Catalog/categories/variants, ticket, customer/fulfilment, billing/payment, unpaid invoices and invoice preview. Categories wrap, product images use compact 4:3 frames, and the header grows with its content rather than clipping to 38.5px. Drafts, pricing and retry controls remain intact. |
| Products | List, edit dialog, variants, description and asset picker use the shared card/field/sheet treatment. |
| Inventory | Existing catalog/stock management keeps the shared compact list and edit layout. |
| Warehouse | List, address search, coordinates and map/pin form retain interactive maps inside the shared portrait sheet. |
| Couriers | List, active state, coverage/rates, bands and fare preview. Rate-band editors use two columns instead of squeezing four fields into one row. |
| Customers | Profiles, account view, credits/compensation, histories and security disclosures. Neutral compact profile cards replace the oversized decorative hero treatment. |
| Visitors | Identity, orders and device records share the same portrait list/disclosure typography and spacing. |
| Payments | Methods, bank/wallet details, secure links, QR/logo pickers and SMS Bridge. Shared cards and fields; local module search correctly routes SMS to Payments. |
| Charges | Fee fields, conditions and schedules retain their behavior in consistent compact sheets. |
| Promos | Voucher rules, product/variant eligibility, audiences, schedule/limits, PNG generator and delivery use the shared sheet hierarchy. |
| Assets | Upload, type/search filters, image selection, previews and pagination use compact rows, wrapped controls and thumbnail frames. |
| Media | Existing categories, video/cover upload, takedown reasons/settings and previews inherit shared cards, spacing and controls without altering playback. |
| Secretary | Flow/menu tree, trigger/reply/button editing, simulator, broadcast/edit/delete and Stories scheduler. Two-column main navigation/actions and consistent rounded controls retain deep menu navigation. |
| Support | Tickets, reply threads, attachments/statuses and FAQ editor. Rich toolbars wrap; tables and long content stay inside the portrait width with fixed table layout and wrapping cells. |
| System | Diagnostics and API settings for OCR, TomTom and IPLocate. The root now participates in the bounded scroll shell; settings are no longer inside an unscrollable legacy full-screen main. |

Notifications' retained legacy component also uses the bounded shared shell. It is not added as a new dashboard module. The existing 16-module directory remains complete and searchable by module name and tool keywords. Search runs locally and preserves the existing backend request behavior.

## Functional findings corrected

- System diagnostics previously called `health`, which is excluded from the native feature RPC allowlist. It now checks a verified Admin session through `getTelegramSession` and reports rejected sessions as a failure.
- The address diagnostics probe used legacy Geoapify configuration despite TomTom being the active provider. It now reads TomTom configuration status.
- Catalog diagnostics explicitly skip media resolution to avoid unnecessary image work.
- Four identical obsolete CSS rules were removed. Existing native services/plugins, routing, batching, launcher artwork and signing identity are retained.

## Validation boundary

The regression suite exercises production handlers and rendered components using controlled fixtures. The added workspace test checks every dashboard route/back action with panel fixtures, keyword search without RPCs, the actual System API/diagnostic views with successful and rejected sessions, and the actual existing courier editor. Existing focused suites cover POS/cart, Orders, customers, credits, catalog/rules, Support, Secretary, Assets/media, native auth and batching. CSS is parsed and vertical-layout contracts are checked; jsdom is not a browser layout engine and does not prove physical pixel fit or on-phone appearance.

The Android release must package the exact final validated `dist`, pass signature verification, match the previous APK certificate and preserve all 15 launcher PNGs and existing native classes/services. Target version: 1.4.0, versionCode 6. The prior working APK is `PRIME-Admin-Support-RichText-v1.3.1.apk`; its bundled web files matched the pre-audit Checkout build and its launcher PNGs matched source.

No attached ADB device is available. Physical Android/Telegram appearance, touch/keyboard behavior, permission prompts, live SMS ingestion, QR scanning and actual payment/message delivery remain unverified. No customer transactions or outgoing messages are created for this redesign validation.

## Sandbox validation result

The final `npm run validate:miniapp` passed all 78 local regression scripts, production TypeScript, backend syntax, Worker safety/bundling checks and the 2,411-module production build. Capacitor synchronized all four existing Android plugins without changing any of the 64 recorded native Java, manifest and PNG resource files.

Validated dist: 121 files. Root SHA-256: `acb956111a40fe832d5f6e9b3c03c743e7f37594ee73712c27c636131b3b0155`.

## APK verification result

The offline Sandbox Gradle build succeeded in 2m 3s. APK 1.4.0 (versionCode 6) passes signature verification with the previous certificate, bundles all 121 validated dist files byte for byte, and retains all 15 launcher PNGs, all 28 previously recorded application class descriptors and identical Capacitor plugin registrations. All 64 recorded native source/resource hashes remain unchanged.

APK SHA-256: `4a7d9d2d5443aa50cce1ab162f39767d20f27713232648e94dbcdd52fe0cd1a3`. Delivered as `/storage/emulated/0/Download/PRIME-Admin-Mobile-v1.4.0.apk`. The prior working APK remains intact. Physical device validation remains outstanding as described above.
