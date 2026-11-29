# Channel Mini App launch investigation

## Confirmed phone behavior

- The bot's normal SHOP menu opens the shop.
- The direct link `https://t.me/primenetworkphbot?startapp=shop` opens from Saved Messages.
- Both bare and explicit startapp links produced an empty Telegram Mini App window when launched from the channel inbox.
- The owner confirmed Main Mini App URL `https://app8830494959.tgcloud.ai/`; the bot SHOP menu uses the same URL.
- The button URL was checked in the database and in the owner's long-press screenshot.
- Public HTML/application assets matched the validated deployed files.

These comparisons point to the channel launch context. The exact Telegram client/server error has not been observed, so a specific Telegram bug or unsupported API case is not established.

## Unsuccessful mitigations and recovery

An early-ready startup surface and an independent web-to-Telegram launch handoff passed their automated tests but did not resolve the owner's reported channel launch failure. Their source and artifacts were preserved outside the repositories in the release/recovery folders. Both experiments were removed from the active source and static release. The exact previously validated web dist was restored without rebuilding or replacing the working native APK.

The saved Welcome ORDER NOW button was restored to `https://t.me/PrimeNetworkPHbot`, the original bot-chat entry. This restores the previously working route; new customers may still need Start before SHOP. Previously sent messages keep their original buttons. Secretary's channel inbox, personalized welcome, inline links, per-customer cooldown and manual pause/resume remain deployed and unchanged.

A direct, one-tap channel-to-shop launch remains unresolved. Further investigation needs the actual Telegram launch failure or a controlled comparison of Main Mini App launches from the bot profile and channel inbox on another Telegram client. Do not publish another URL variation as a confirmed fix based only on desktop HTTP checks.
