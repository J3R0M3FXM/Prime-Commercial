# Channel Mini App launch investigation

## Current saved route: named Mini App, channel phone test failed

The owner completed BotFather registration and supplied the named Mini App link `https://t.me/primenetworkphbot/Shop` (short name `Shop`, preserving case). The saved Welcome ORDER NOW button now uses that exact link directly, without an intermediate channel post. A compare-and-set update changed only that button URL and the flow update timestamp; readback verified every other flow field and button was preserved. No app/backend deployment was required and no test message was sent.

The owner tested this named link: it still opens a blank window from channel Direct Messages, while the BotFather link opens the app successfully and routes the owner to POS. Named Mini App registration therefore did not resolve the channel-context launch failure. Do not describe this route as fixed. Previously delivered welcome messages retain their old buttons; an existing message linking to the public post does not test this change. The shared Welcome flow affects new welcome messages in both Secretary entry points.

## Confirmed fallback route

The owner authorized one quiet public channel post, published as PRIME Core at https://t.me/PrimeCorePH/5. Its text is PRIME SHOP / Browse products, check prices, and place your order. Its OPEN SHOP URL is `https://t.me/primenetworkphbot?startapp=shop`.

The owner confirmed this post's OPEN SHOP button opens the shop. It was temporarily the saved Welcome ORDER NOW destination, requiring two taps. Keep post 5 available as a known working fallback after the named Mini App route also failed the channel phone test. No additional post, pin or customer message was sent.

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

## Named-app phone result and POS landing

The owner reports the registered `Shop` link renders the app when tapped in BotFather but remains blank from the channel inbox. This adds a second launch API to the failed channel-context comparisons; it does not reveal the underlying RPC error.

The storefront authentication code in `app/page.tsx` redirects verified admins through `adminDestination`. With no start parameter and a saved per-staff POS preference, `lib/admin-destination.ts` returns `/admin?view=pos`; `app/admin/page.tsx` opens that module. This is a separate, post-load navigation path, not evidence that the named Mini App URL itself targets POS. Customer sessions do not enter that admin branch. No landing-page behavior or authorization was changed.

Telegram documents that `messages.requestAppWebView.peer` is the current chat when a link is clicked within a chat: https://core.telegram.org/method/messages.requestAppWebView. Together with the previously inspected Android handling, this is consistent with a chat-context failure; it remains an inference, not a captured server error or proof that all Telegram clients fail.

## Customer and admin comparison

The owner confirmed that **both** a customer account messaging the channel and an admin account viewing its inbox get the blank launch. This rules out an admin-only failure in these phone tests. The owner account's separate successful BotFather-to-POS launch remains consistent with the existing admin routing.

A fresh review of Telegram's documented Main and named Mini App link parameters found no supported parameter to override the launch chat peer. The inspected Android named-app path passes the current ChatActivity user/chat as `requestAppWebView.peer` and leaves its error callback empty. Changing the app's own React route cannot repair a request failure that occurs before its page loads; whether this is the actual failing request still needs a captured client error. An existing adb installation found no connected debugging devices, so no Telegram client RPC log was obtained. No app source, deployed assets, launch settings or customer messages were changed for this comparison.

## Capture the hidden Telegram launch error

Upstream `ConnectionsManager.java` logs `object + " got error " + error.code + " " + error.text` when logging is enabled (except the internal -2000 case). This is a network-level log and can capture an RPC failure even when the webview error callback shows nothing. It does not guarantee that the current failure is an RPC rejection.

Phone capture procedure:
1. In Telegram Settings, use the version footer twice to open Debug Settings (the inspected current SettingsActivity uses two taps; older layouts may require two long presses).
2. Enable Logs.
3. Reproduce the named Shop link's blank launch once from channel Direct Messages. Then open the same link from BotFather once as the successful control. Note the approximate times.
4. Return to Settings and use Send Logs; save the generated logs.zip to the phone Downloads folder through the system share sheet. No report needs to be sent to another person or service.
5. Disable Logs after capture. Inspect locally for requestAppWebView/requestMainWebView errors and the control request; report only the relevant error code/text, keeping unrelated account data out of output.

`ProfileActivity.sendLogs` creates a ZIP and opens the Android share sheet. No diagnostics archive is currently present in Downloads, and no device-debugging connection is available. This is the outstanding input before a targeted fix can be chosen. No production code or configuration changed during this investigation.

Verified upstream paths:
- https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/tgnet/ConnectionsManager.java
- https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/ui/SettingsActivity.java
- https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/ui/DebugSettingsActivity.java
- https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/ui/ProfileActivity.java
