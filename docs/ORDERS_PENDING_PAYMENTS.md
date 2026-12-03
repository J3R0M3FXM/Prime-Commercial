# Pending payments in Orders

Admin → Orders → Status → Pending Payments lists open unpaid/awaiting-payment orders from POS and the shopfront. Completed, delivered, cancelled, expired and rejected records are excluded. Receipt submissions continue through the existing Payment Review filter.

Open a POS order to preview or send its invoice using its saved payment method, or confirm payment after verifying the exact amount received. Confirmation uses the existing admin-only sendPosInvoice endpoint, including its deadline, edit/cancellation, concurrent-change and duplicate-payment guards. Orders refreshes transaction details and available workflow actions after confirmation. Confirmed orders leave the pending-payment filter and can proceed to Processing. Expired invoices remain visible while their order is pending, with payment confirmation disabled and cancellation guidance.

POS creates sales and unpaid invoices and can show/send the newly created invoice. Its separate pending-invoice list, list requests, payment confirmation handler and Home Screen Shortcut controls are removed. Interrupted-sale retry and draft recovery stay in POS. The native POS bootstrap now reads only its five required collections. Existing direct POS launch links and installed launcher assets are preserved.

The invoice preview is shared by POS and Orders and remains constrained to the portrait mobile width with vertical scrolling and an explicit close button.

Diagnostics healthy lights are 8 px, dark green (#166534), and retain independent blink phases and reduced-motion support. Service icons consistently use blue (#1557b0) with 2.6 stroke weight. Degraded orange flickering, failure red, service detail dialogs and the 15-second refresh cadence remain in place.

Delivery slips use uppercase IBM Plex Mono 600 at 25 px for the receiver, 12 px Lato for the address, and centered additional notes on a separate line (NONE PROVIDED when empty). Unit/landmark details and delivery notes are combined on that separate notes line. The collection amount uses the peso sign, including ₱ 0.00; the currency glyph is explicitly included in font loading before rendering. The 38 mm continuous layout, barcode, collection box, courier artwork and Bluetooth printer flow remain in place.
