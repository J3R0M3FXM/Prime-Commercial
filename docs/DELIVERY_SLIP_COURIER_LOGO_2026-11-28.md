# Delivery Slip courier logo and collection columns

The standalone courier name is removed. The existing centered 240px collection rectangle is divided equally into two columns with a 2px divider. The configured courier logo is centered in the left column, preserving its proportions within 104 × 56px. The collection label and amount are centered in the right column and fit to its width. Missing collection amounts still print PHP 0.00.

Opening a slip resolves the courier through the existing Admin courier list, including inactive couriers needed by older orders. The order's courier ID takes precedence over its name. Legacy name-only orders require exactly one matching configured courier. An existing logo reference avoids the list request. Telegram media references resolve through the existing media transfer layer before artwork loading. This adds no work to order queue refreshes and requires no backend changes.

Courier artwork is composited against white and converted to opaque binary black/white pixels before being placed in the slip. White JPEG backgrounds stay white; transparent pixels become white. Missing, ambiguous, unreadable, or inaccessible logos prevent printing an incomplete slip and show an actionable error. Retry slip explicitly regenerates the preview without sending a print job.

The name/contact/address fonts, faded separators, collection default, 33px barcode, gapless order number and two-line-spaced tamper footer remain as established in the preceding typography release. The shared PNG continues to supply preview, download, Android printing, and Bluetooth printing.

Validation covers exact ID matching despite duplicate names, legacy ambiguity, logo recovery, black/white conversion including alpha, preserved logo proportions, both columns and divider, zero collection amounts, existing document/footer behavior, and native print job/error behavior. Related order-register, invoice and portrait checks plus production typecheck/build and APK preservation checks are run. Physical printer output is not claimed by the automated checks.
