# POS categories and 38 mm Delivery Slip

POS category buttons wrap into four columns with distinct bright fills. Selection uses a dark inset outline while retaining each fill. Existing filters and checkout behavior remain intact.

In Orders, open a transaction, select Fulfillment and choose **Generate Delivery Slip · 38 mm**. The portrait preview offers **Print / Save PDF** and **Save PNG**. Missing recipient, phone, address, provider, order number or timestamp blocks generation with a visible error. Generation stays disabled while order details load or fail.

The label contains PRIME, order number, saved order date/time in Asia/Manila, a spacer, larger centered uppercase receiver name, phone and complete delivery address. Another spacer precedes the provider. COLLECT UPON DELIVERY shows the saved payable-on-delivery amount only for upon_delivery courier payment. Legacy records without a payment mode use their positive payable-on-delivery amount. Explicit prepaid records never request collection.

The notice reads DO NOT ACCEPT IF THIS LABEL IS TAMPERED WITH. A Code 128 barcode encodes the exact order number, with the readable number beneath it. No item totals, payment proof or security data appears.

The monochrome image is 304 dots wide, approximately 38 mm at 203 dpi, with white side margins. Height grows with content. Barcode bars retain integer dot widths and quiet zones. Excessively long order numbers are rejected instead of squeezed until unreadable.

The additive ThermalPrint native plugin opens Android printing with monochrome, zero-margin 38 mm custom media and creates a single PDF page sized to the label length. Existing authentication, SMS services, icons and plugins remain. Browser printing uses matching physical page dimensions. Printing needs a compatible printer service; Android also offers Save as PDF. PNG export supports compatible thermal printing apps.

Validation covers actual canvas and barcode rendering, growing height, required fields, receiver typography, prepaid collection suppression, oversized barcodes, existing POS interactions, and the full release gate. Android compilation and APK preservation evidence are stored outside the repositories. No attached phone or physical thermal printer was available for a print-quality check.

Direct Bluetooth printing is available in the APK: pair a Classic Bluetooth ESC/POS printer in Android Settings, choose Load paired printers, grant Nearby Devices access on Android 12+, select the device and choose Print via Bluetooth. The native plugin uses bonded devices only, requires no scan or location permission, sends 304-dot monochrome raster blocks with short pacing, and prevents simultaneous Bluetooth jobs. It performs no automatic retry, because connection failure may leave a partly printed label. BLE-only or proprietary printers require their vendor print service through the system print action. No physical Bluetooth printer was available for hardware validation.

Release validation passed all 80 local root regressions, backend/Worker/CORS checks, production TypeScript and the 2,467-module production build. The v1.4.3 / versionCode 9 APK compiled successfully and matches all 120 final dist files. Its signing certificate, 15 launcher PNGs, 28 existing app class descriptors and 61 unchanged native source/resource files match the preserved release baseline; the entrypoint and manifest contain only the intended additive printing registration and Bluetooth permissions.
