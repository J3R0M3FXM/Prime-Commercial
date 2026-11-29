# Channel Mini App launch investigation

## Current saved route: named Mini App, phone test pending

The owner completed BotFather registration and supplied the named Mini App link `https://t.me/primenetworkphbot/Shop` (short name `Shop`, preserving case). The saved Welcome ORDER NOW button now uses that exact link directly, without an intermediate channel post. A compare-and-set update changed only that button URL and the flow update timestamp; readback verified every other flow field and button was preserved. No app/backend deployment was required and no test message was sent.

This is a different launch path from the Main Mini App links tested below. It is a candidate fix, not yet a confirmed resolution: the owner must tap the named link from the channel Direct Messages context and confirm the shop renders. Previously delivered welcome messages retain their old buttons; an existing message linking to the public post does not test this change. The shared Welcome flow affects new welcome messages in both Secretary entry points.

## Confirmed fallback route

The owner authorized one quiet public channel post, published as PRIME Core at https://t.me/PrimeCorePH/5. Its text is PRIME SHOP / Browse products, check prices, and place your order. Its OPEN SHOP URL is `https://t.me/primenetworkphbot?startapp=shop`.

The owner confirmed this post's OPEN SHOP button opens the shop. It was temporarily the saved Welcome ORDER NOW destination, requiring two taps. Keep post 5 available as a known working fallback while the named Mini App route awaits phone validation. No additional post, pin or customer message was sent.

## Investigation and recovery history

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

During recovery, the saved Welcome ORDER NOW button was restored to `https://t.me/PrimeNetworkPHbot`, the original bot-chat entry. This restores the previously working route; new customers may still need Start before SHOP. Previously sent messages keep their original buttons. Secretary's channel inbox, personalized welcome, inline links, per-customer cooldown and manual pause/resume remain deployed and unchanged.

A direct, one-tap channel-to-shop launch remains unresolved. Further investigation needs the actual Telegram launch failure or a controlled comparison of Main Mini App launches from the bot profile and channel inbox on another Telegram client. Do not publish another URL variation as a confirmed fix based only on desktop HTTP checks.

## Android version and client-source evidence

The owner's Settings screenshot `Screenshot_2026-11-30-01-59-56-643_org.telegram.messenger.web.jpg` shows Telegram for Android **13.3.1 (7346), direct arm64-v8a**. Telegram's published direct APK entry lists the same version/build. The upstream Android repository's gradle.properties also reported APP_VERSION_NAME=13.3.1 and APP_VERSION_CODE=7346 during inspection.

In upstream `org/telegram/ui/bots/BotWebViewSheet.java`, TYPE_WEB_VIEW_BOT_MAIN constructs a messages.requestMainWebView request using the current ChatActivity's peer. The request callback's `if (error2 != null)` branch is empty; only a successful response calls loadFromResponse(). BotWebViewAttachedSheet.java contains the same pattern. This is a concrete client-side path consistent with an unchanged loading placeholder when Telegram rejects a launch from a particular chat context. It does not establish which RPC error occurred on the owner's phone.

The relevant BotWebViewSheet.java file's most recent modifying commit was `7be672ead283d022812d75c729d3a04dd4c2a2c6` (update to 13.2.1), and the inspected 13.3.1 tree still contains that code:
- https://github.com/DrKLO/Telegram/blob/7be672ead283d022812d75c729d3a04dd4c2a2c6/TMessagesProj/src/main/java/org/telegram/ui/bots/BotWebViewSheet.java
- https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/ui/bots/BotWebViewAttachedSheet.java
- https://core.telegram.org/method/messages.requestMainWebView
- https://t.me/s/tandroidapk

Reproduction for further client investigation: in the same Telegram account, open `https://t.me/primenetworkphbot?startapp=shop` from Saved Messages (owner reports success), then from @PrimeCorePH channel Direct Messages (owner reports empty app loader). The bot's ordinary SHOP menu also succeeds. No Telegram account credentials or client logs were collected, and no external bug report was submitted.
