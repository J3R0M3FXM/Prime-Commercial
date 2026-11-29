# PRIME Core channel inbox

Channel: @PrimeCorePH, immutable Telegram channel ID `-1005939483440`.
Customer link: https://t.me/PrimeCorePH?direct
Bot: @PrimeNetworkPHbot, existing Secretary engine and configured menus.

Channel Settings > Direct Messages must be enabled with 0 Stars. The bot and responding operators need Manage Direct Messages. Save the permission changes. Channel post signatures remain off. Customers use the channel inbox; a staff coordination group is optional.

## Routing and behavior

Telegram delivers channel DMs as `message` updates, not `business_message` updates. `handlers/message.js` delegates to the shared Secretary handler. Every channel message/callback verifies the inbox with `getChat`: `is_direct_messages` must be true and `parent_chat.id` must match the fixed channel ID. Public channel posts, ordinary bot DMs/groups, other channels, bot messages and replies sent as the channel are ignored.

Sends use the inbox chat ID and `direct_messages_topic_id`; edits use inbox chat ID and message ID. No business connection ID is sent for channel conversations. The topic's customer identity supplies template variables, including on callback messages authored by the bot.

Existing `telegram_automation_chats` state is reused without a migration. Each channel conversation uses `business_connection_id = channel:<inbox-id>:<topic-id>` and `chat_id = <customer-user-id>`. The existing Secretary conversation list and pause/resume operation therefore work with independent channel conversation state. Business-account state and configuration remain separate and unchanged.

The same enabled flag, welcome flow, photos, triggers, fallback and inline menus apply. Welcome eligibility is 12 hours after `lastBotMessageAt`; initial welcome and triggered replies update that clock. Menu edits leave that clock unchanged, matching the existing callback handler. Manual pause stops channel messages and button actions; resume restores them. Test-mode semantics remain unchanged. Staff replies do not automatically pause the bot. The legacy 24-hour takeover timestamp remains non-blocking, matching the existing engine.

Photo/media helpers were consolidated unchanged into `telegram-automation.js` to make room for the channel message handler within the existing 100-module cap. Broadcast and story imports now use that shared module. No feature was removed, no schema migration or native/static release is required.

## Validation and live acceptance

Run `node --experimental-vm-modules scripts/test-secretary-channel.mjs`, Secretary UI and broadcast regressions, Telegram contracts and native source parity. Cloud preview compiles the complete local module set and checks the actual bot/channel permission and saved welcome/menu availability without sending messages.

After promotion, deploy the exact validated backend module set with a revision check, retaining the existing static bundle. Refresh the managed webhook without dropping pending updates; it must include message, business_message, business_connection and callback_query.

From an ordinary customer account, open the customer link and send Hi. Confirm welcome/photo and buttons, nested navigation, reply identity, independent conversations, staff replies, manual pause/resume, and continued native staff inbox access. Automated tests do not certify on-phone appearance or live message delivery. Do not replace the old public contact until this acceptance test passes.
