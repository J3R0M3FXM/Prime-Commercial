# Promo Rewards

The portrait Promo workspace uses a three-column overview and two-column editor fields. Voucher Type and Reward Type are always visible. Purchase requirements, audience restrictions, and schedules expand independently. No tables or horizontal scrolling are used.

Free Item(s) supports up to 20 product/variant lines, each with a whole quantity. All configured gifts are included, priced at zero and reserved through the existing inventory hold/compensation flow. Older single-product rewards remain readable. Gift choices survive editing and unrelated updates.

Discount Fees & Charges and Waive Fees & Charges target delivery, all configured checkout charges, or both. Discounts support fixed amounts or percentages. Fixed amounts share one cap, covering delivery first and then charges. Percentage discounts apply to each eligible component. Waivers cover the eligible amount. Products are never discounted by these reward types. Delivery upon fulfillment remains separate from payable now. Server checkout and POS recompute fees from current configuration. Persisted charge lines show their net value and retain original/discount amounts.

Validation covers editor save/reopen, conditional controls, metadata persistence, invalid gifts, fee targets, shared caps, gift inventory quantities and synchronous checkout confirmation.

POS also offers direct staff fee discounts without a voucher or customer link. Under Discounts & Credits, choose fixed, percentage or waiver and the target fees. These apply after voucher savings, are capped to the remaining fees, persist with checkout/draft recovery and reset for the next sale.

## Admin Notification Delivery

Order notifications track status, payment state, and workflow stage, rather than maintenance timestamps or versions. Legacy signatures are silently rebaselined. The gateway returns only the newest event per entity from the last ten minutes and excludes the old generic-alert backlog. The APK prevents overlapping polls, persists seen text per entity, uses one notification ID per order, updates existing notifications quietly, and applies a five-minute burst cooldown. The monitor foreground notification, SMS forwarding, wakelock controls, and launcher icons are preserved.

## Issued Credit Reversal

Customers → Staff Tools → Store Credit audit exposes Reverse Credit on positive compensation, received-credit, and refund entries. A reason and confirmation are required. Reversal deducts the full original amount only when the available balance covers it. The original entry remains; an admin-attributed reversal entry records its ID. A deterministic ledger ID and SQLite trigger commit the deduction and reversal atomically, preventing duplicate/concurrent reversals and negative balances. Transfers between customers are excluded.

## Cart Redemption and Additional Gifts

Free Item Application distinguishes Make Cart Item(s) Free from Add Extra Bonus Gift(s). New vouchers default to cart redemption. Existing vouchers keep their original bonus-gift behavior until explicitly changed. Cart redemption requires the exact configured product, variant and quantity in the paid basket, deducts its authoritative catalog price and reserves the purchased quantity once. It does not add a duplicate gift. Other products, extra units, configured fees and delivery remain payable unless separately covered. Bonus gifts keep the paid basket unchanged and add zero-priced, inventory-reserved lines. Customer review labels distinguish covered cart items from additional gifts.
