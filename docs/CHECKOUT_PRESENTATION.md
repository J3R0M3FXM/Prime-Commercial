# Checkout presentation

The November 30 customer screenshots showed repeated delivery fee reminders, oversized payment cards, empty review fields and duplicate confirmation headings. The customer-facing checkout now uses:

- A structured Active Weather Bulletin, with one impact message, grouped source bulletins and optional details.
- A flat review ledger. Courier identity appears with the address details; the delivery fee appears once in the charge breakdown, with its payment timing. Optional unit/landmark and rider notes appear only when supplied.
- A compact payment summary: Pay Now, plus Pay Courier on Arrival when applicable. Each amount appears once on that step, followed by the payment selector and receipt instruction. Free delivery remains explicit.
- A concise submitted state with one success icon, order/queue details, truthful receipt verification status and one courier-payment row. The page header supplies the Order Submitted heading.

Existing queue data, charge-load guards, promo/subsidy calculations, credits, payment selection, receipt scanning, order submission and action handlers remain intact. Product line totals retain the unit-price breakdown when quantity exceeds one. The cart review uses the checkout's main vertical scroll instead of a nested item-list scroller. Header, subheader, footer, portrait width and native assets are unchanged.

Verification covers the rendered bulletin and asynchronous lifecycle, real payment method/receipt flows with the compact summary, confirmation payment states and amount uniqueness, business picker/travel copy, server quote/promo totals and checkout guards. Typecheck and the production build are required before promotion of the exact dist.

## Viewport regression fix

The bulletin's Weather/Roads labels share an intrinsic grid column with unbroken labels, so fallback fonts and larger text cannot split Weather into separate lines. Checkout uses a measured visible height and three grid tracks: header, scrollable content, and actions. Broad page-flow selectors exclude the checkout scroller. Background document scrolling is locked while open and previous styles/scroll position are restored on close.

`bindCheckoutViewport` measures the explicit shopfront header/navigation and visual viewport, recalculating after resize, panning, focus, Telegram viewport events and delayed keyboard animations. Header/navigation size changes are observed. `test-checkout-viewport.mjs` loads the real CSS cascade in JSDOM and exercises normal, resized and panned rectangles, keyboard dismissal/settling, callbacks and cleanup. These are automated CSS/viewport checks, not an on-device Telegram rendering test. Telegram client content restrictions are controlled by Telegram and are not changed by this layout fix.
