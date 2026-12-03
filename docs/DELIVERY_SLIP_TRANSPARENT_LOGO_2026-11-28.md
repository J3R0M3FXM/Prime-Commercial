# Delivery Slip logo backgrounds

The courier logo print mask now removes its background instead of converting the whole colored card to a black rectangle. The stored courier images are unchanged. Colored or dark cards with light artwork become black lettering and symbols on transparency; white-background artwork also becomes black ink on transparency. Edge-connected decorative frames are removed. Dark service text inside contrasting yellow badges, including Lalamove PRIORITY, is retained while the badge fill is removed.

The resulting mask is cropped to its visible artwork and fitted proportionally into the existing left-hand courier column. Processing is bounded to a maximum 1024px source dimension. The right-hand amount, existing document typography, separators, barcode, footer, PNG download and native printing all use the same existing pipeline.

Validation includes synthetic colored/white/transparent backgrounds, frame removal, service-badge preservation, transparent whitespace and empty-image rejection. A read-only live check loaded the six configured courier images and exercised the same mask function against all six original 600 × 300px JPEGs; all produced cropped black masks with transparent backgrounds. Local validation images and logs are kept outside the active repositories. No diagnostic endpoint was deployed and no courier asset was replaced.
