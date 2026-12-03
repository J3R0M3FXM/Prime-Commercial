# Delivery Slip typography and separators

The receiver name is uppercase, centered, 25px Roboto Condensed at weight 400 (the explicitly requested numeric weight). Contact numbers use 20px IBM Plex Mono Semibold (600). Addresses use 15px Lato Regular (400). Courier names use 20px Lato Condensed (400). These field-specific choices follow the user's explicit overrides of the general technical-label font rule. The renderer measures and draws each line with the same complete font specification and explicitly awaits those webfonts before exporting the PNG.

Two 2px horizontal separators frame the receiver/contact/address block. They fade to transparent at both edges and reach black in the center. Each has 8px clearance to the adjacent text.

A centered outlined rectangle shows COLLECT AMOUNT and the amount. An absent collection amount prints PHP 0.00, including prepaid delivery.

The barcode bars are 33px tall, approximately half the previous 65px. The barcode retains its horizontal quiet margins and top margin. Its bottom margin is zero, and the order number begins immediately below its image. The uppercase tamper notice follows the order number after two blank 16px lines. It uses Roboto Condensed Semibold (600), reducing its font size as needed to fit the full notice on one line within the printable 272px width. Continuous slip height includes the complete footer.

Validation covers exact field font specifications and awaited font loading, separator thickness and faded edges, barcode-to-caption spacing, footer order and two-line gap, single-line notice fitting, complete long addresses, invoice artwork, PNG export, native print payload and Bluetooth job/error behavior. Production typecheck/build and related invoice/portrait regressions are also checked. Physical printer output is not verified by these automated checks.
