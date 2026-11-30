# Checkout presentation

The November 30 customer screenshots showed repeated delivery fee reminders, oversized payment cards, empty review fields and duplicate confirmation headings. The customer-facing checkout now uses:

- A structured Active Weather Bulletin, with one impact message, grouped source bulletins and optional details.
- A flat review ledger. Courier identity appears with the address details; the delivery fee appears once in the charge breakdown, with its payment timing. Optional unit/landmark and rider notes appear only when supplied.
- A compact payment summary: Pay Now, plus Pay Courier on Arrival when applicable. Each amount appears once on that step, followed by the payment selector and receipt instruction. Free delivery remains explicit.
- A concise submitted state with one success icon, order/queue details, truthful receipt verification status and one courier-payment row. The page header supplies the Order Submitted heading.

Existing queue data, charge-load guards, promo/subsidy calculations, credits, payment selection, receipt scanning, order submission and action handlers remain intact. Product line totals retain the unit-price breakdown when quantity exceeds one. The cart review uses the checkout's main vertical scroll instead of a nested item-list scroller. Header, subheader, footer, portrait width and native assets are unchanged.

Verification covers the rendered bulletin and asynchronous lifecycle, real payment method/receipt flows with the compact summary, confirmation payment states and amount uniqueness, business picker/travel copy, server quote/promo totals and checkout guards. Typecheck and the production build are required before promotion of the exact dist.
