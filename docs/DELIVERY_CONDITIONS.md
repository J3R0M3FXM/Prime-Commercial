# Delivery weather and road notices

Customer checkout's Delivery step presents a full-width Active Weather Bulletin with a blue accent, aligned Weather/Roads rows, a Philippine-time check timestamp and one delivery-impact message. Sources and full reports stay under Bulletin Details. Matching bulletins are grouped only when event, severity, title, issue/expiry dates and publisher agree; their warehouse and delivery locations remain explicit. Missing and stale updates remain labelled, and no report is treated as proof of safe roads. Notices load separately from courier prices. Pricing, payment timing, store status, POS and order submission retain their existing rules. Notices do not add an invented weather-delay estimate.

The existing `getDeliveryQuote` endpoint accepts `action: "conditions"` with the saved quote ID, courier and destination. It verifies the Telegram user, quote expiry, exact destination and active courier before accessing providers. The server retains actual TomTom route geometry in the saved quote and excludes it from the customer response. POS does not request this additional geometry.

## Providers

- PAGASA/PANaHON: `https://panahon.gov.ph/api/v1/cap-alerts`, with `Accept: application/json`. No key or Google billing is required. This is a public website interface without a documented SLA; payload changes and outages must fail safely. Shared cache: five minutes.
- Waze through OpenWebNinja: `/waze/alerts` with `X-API-Key`, using the private `openwebninja_api_key` system setting. Shared snapped-area cache: fifteen minutes. `/usage?api_id=waze` is checked and cached for one hour; an atomic persisted budget reserves calls against the remaining allowance, capped at the current Basic plan's 50 requests per billing period. Failed attempts are conservatively counted. No subscription is purchased or changed.

An atomic 45-second cache lease avoids concurrent upstream stampedes, with a one-minute retry cooldown. Quota uncertainty stops new Waze requests. Outages may use explicitly labelled saved data; otherwise notices say unavailable. Budget is shared by all customers, so the small monthly allowance can still run out. Other consumers of the same API key can reduce the real provider allowance between quota checks; provider errors remain non-blocking.

## Matching and display

PAGASA advisories match warehouse and destination polygons, use Philippine-time issue/expiry dates, and show the matched area's own severity rather than the bulletin's highest severity. Expired advisories and NOTE records are excluded. Both WGS84 coordinate orders and polygon holes are supported. Unknown projected coordinates are skipped, with an incomplete-coverage notice. This checks endpoint areas, not every road segment.

Waze floods and closures are matched within approximately 250 metres of the proposed road route. When route geometry is unavailable, the UI explicitly labels reports as surrounding-area reports. Provider filtering and result caps can omit incidents; no returned reports never means roads are clear. Report dates and older reports are identified. Neither source confirms water depth or vehicle passability. Couriers must confirm the route.

All provider text is rendered as text, never raw HTML. Responses are ignored when their checkout request has become stale. Provider failure or slow lookup cannot disable checkout.

## Validation

`test-delivery-conditions.mjs` exercises real helpers and SQLite cache/budget operations, expiry, local severity, polygons, route matching, outages and quote authorization. `test-delivery-conditions-ui.mjs` mounts the actual notice and checkout effect to verify timestamps, coverage, escaped text, stale-response rejection and uninterrupted checkout. Quote and POS routing tests cover geometry redaction and unchanged POS payloads. These checks are included in `validate:miniapp`.
