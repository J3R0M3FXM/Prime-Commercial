# Product spreadsheets

Admin Products and Inventory share a spreadsheet toolbar. Download an empty template or export the complete catalog as Excel `.xlsx` or Google Sheets compatible `.csv`. In Google Sheets, import the file, edit values, then download it for upload here. This is file exchange, not a linked Google account or live synchronization.

Import first validates and previews every row. Apply import explicitly saves the validated file as one database operation. Errors block the entire file. Re-export before editing to obtain current product IDs, variant IDs and revision values; stale revisions reject conflicting edits. Repeating an already applied file does not duplicate products.

Use a unique `product_key` for each new product and a `variant_key` for each new variant. Existing records use their exported IDs and revision. Keep rows for different volumes, contents and formulas separate. Omitted variants remain intact. Blank cells preserve existing values; `[CLEAR]` explicitly clears supported text/image/list fields. Zero stock and FALSE are meaningful values. New products default to inactive unless explicitly marked TRUE. For products with variants, leave parent price and stock blank; these are derived from variants.

Images are references (HTTPS, existing root-relative asset paths or tgmedia references), not embedded spreadsheet pictures. Tags and gallery cells contain JSON arrays. Formulas, macros and legacy `.xls` files are unsupported. Limits: 5 MB upload/export, 1,000 data rows, 200 products per import and 20 MB expanded workbook size. Hidden spreadsheet rows are included. The workbook Instructions sheet documents columns and edit behavior.

Exports use Android's existing save-file dialog in the Admin APK, and browser downloads on the web. Native attachment MIME support includes CSV and XLSX without adding permissions. Workbook parsing uses pinned SheetJS 0.20.3 from its [official distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/), loaded only when needed.

The existing authenticated manageProducts endpoint handles export, preview and atomic apply; no backend module or schema is added. Tests cover spreadsheet round trips and bounds, preview UI and retry, real SQLite atomic conflict handling, variant preservation, zero stock, revisions and repeated imports.
