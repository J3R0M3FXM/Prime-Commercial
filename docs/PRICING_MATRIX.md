# Pricing Matrix

Open Admin → Products → Add/Edit Product → Pricing Matrix. Choose grams or milliliters and enter the 0.10 and 1.00 reference prices. Generate preview shows retail quantities 0.10, 0.20, 0.30, 0.40, 0.50 and 1.00, plus bulk quantities 1.50, 2.00, 2.50 and 5.00. Quantities are absolute quantities in the chosen unit, not multipliers of a variant size.

The curve factor is 0.80, constrained so each total increases and each unit price stays the same or falls. The 1.00 reference must exceed 0.10, differ by at least five cents and cost no more than ten times it. Both references remain fixed. Bulk target discounts are 2%, 4%, 6% and 8%; the preview shows the actual savings and discount after rounding. Prices ending in 9 are preferred only within the valid bounds. When no such price fits, cent precision preserves the pricing rules. Reference prices are capped at PHP 100,000,000.

Intermediate prices can be edited manually. Invalid totals or rising unit prices block applying. Each row defaults to Skip; explicitly select an existing variant or create a new variant. Each existing variant can receive only one row. No automatic match by name, formula or size occurs. New variants require confirmation, have names such as 0.30 ml, and start with zero stock. Existing stock does not transfer. Duplicate generated names are blocked.

Apply prices to draft changes only the selected prices and explicitly created variants. Existing names, IDs, stock, images, tags and custom metadata survive. Any intervening variant edit makes a preview stale and requires regeneration. Preview inputs cannot submit or block validation of the enclosing product save form. Save Product publishes the complete draft through the existing authenticated product endpoint; canceling the product discards it. Product-level custom bundle settings are preserved on save.

Generated prices are normal catalog variant prices, so Excel/CSV import and export include them without another schema or backend module. No new permissions, native plugins or cloud modules are required. The tool follows the portrait editor width and uses vertical rows.

Validation covers calculator invariants across thousands of anchor pairs, actual savings, invalid anchors, manual edits, matching conflicts, new-variant confirmation, stale previews, draft-only application, the real catalog save payload and spreadsheet round trips. Physical phone interaction remains a separate hardware check.
