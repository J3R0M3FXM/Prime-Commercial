# Audit remediation — 1 December 2026

This release repairs the failed order-maintenance manifest, registers omitted pricing/spreadsheet/store-status/SMS regressions, and corrects the inventory check so the Secretary test with a Node VM flag is recognized. Payment response shape and optional-courier quote behavior now have executed endpoint tests instead of exact-source spelling assertions.

A shared supported-payment predicate is enforced by method administration, public instructions and payment-session creation. Admin updates check the saved effective type even when a request omits paymentType. A type comparison on the update prevents a concurrent type change from bypassing activation restrictions. Unsupported/unknown types cannot be offered to checkout; old credentials survive safe deactivation and empty link fields do not erase an existing provider key. The UI offers Manual Transfer, Static QR and Secured Link only; legacy configuration remains visible as unavailable. No provider settlement adapter is invented or enabled.

Delivery slips use the current Lato family for names, contacts and secondary notices. Existing sizes, barcode geometry, courier logo/background handling, collection values and Android/Bluetooth printing are preserved. Obsolete IBM Plex Mono imports are removed. Version 1.4.17 / code 23 packages the exact validated web build and must pass signer, native-source/resource, launcher, plugin and class preservation checks against 1.4.16.

Release sequence: full Sandbox gate; native compilation and packaged-artifact verification; commit validated source; promote source plus exact dist to Checkout; deploy only four changed backend modules and static build; compare fresh remote/public hashes; publish the token-free scheduler manifest/entry/workflow and move its immutable automation ref; verify the job. Do not bypass checksums. Historical migration documents now point to the current capability inventory.

Automated tests and build/source equality do not establish physical phone UI, actual banking transfer, Bluetooth output or Telegram restriction clearance. Keep these limits explicit. Provider-specific API/crypto settlement remains outside the supported checkout capability until its provider contract and credentials are supplied.

The local Termux native build uses the pre-existing compatibility resource tool: `./gradlew :app:assembleDebug --offline --no-daemon -Pandroid.aapt2FromMavenOverride=/data/data/com.termux/files/usr/tmp/prime-audit-fixes-20261201/aapt2` from `android/`, after copying the validated dist with Capacitor. The older system aapt2 cannot read the installed SDK resource jar. No SDK downgrade or global tool replacement is part of this release.

For this release the wrapper uses AAPT2 2.20-13719691 extracted from the retained Gradle dependency archive, rather than depending on an evictable transformed-cache path. The wrapper and exact tool binary remain with the external release evidence.
