import { recordTraffic } from '../lib/visitor-traffic.js';
import { api } from 'sdk';
import {
  findAutomationResponse,
  getSecretaryChannelContext,
  resolveSecretaryPhoto,
  secretaryFlowMedia,
  findWelcomeResponse,
  getAutomationChatState,
  getAutomationSettings,
  keyboard,
  recordBotMessage,
  recordCustomerMessage,
  renderTemplate,
  shouldStartAutomation,
} from '../lib/telegram-automation.js';

export default async function (message) {
  if (!message || message.sender_chat || message.from?.is_bot || message.via_bot || message.sender_business_bot) return;
  const channel = message.business_connection_id ? null : await getSecretaryChannelContext(message);
  const connectionId = message.business_connection_id || channel?.connectionId;
  const chatId = channel?.chatId ?? message.chat?.id;
  if (!connectionId || chatId === undefined || chatId === null) return;
  if (channel && message.from?.id !== channel.chatId) return;
  const sendTarget = channel?.sendTarget || { business_connection_id: connectionId, chat_id: chatId };
  if (channel) message = channel.message;

  const text = String(message.text || message.caption || '').trim();
  const settings = await getAutomationSettings();
  const senderId = message.from?.id == null ? '' : String(message.from.id);
  const isBusinessOwner = Boolean(settings.businessUserId && senderId === settings.businessUserId);
  const isBotGenerated = Boolean(message.via_bot || message.sender_business_bot || message.from?.is_bot);

  // Admin replies are not a welcome cooldown or automation suppression gate.
  // The only welcome throttle is lastBotMessageAt inside findWelcomeResponse.
  if (!channel && isBusinessOwner && !isBotGenerated) return;
  if (isBotGenerated) return;
  await recordTraffic('Secretary',channel?'Channel Message':message.text?'Message':'Media or Other',message.from);

  const now = new Date();
  const state = await getAutomationChatState(connectionId, Number(chatId));
  if (!shouldStartAutomation(state, now)) {
    await recordCustomerMessage(connectionId, Number(chatId), now);
    return;
  }

  let result;
  if (state?.testMode === true) {
    const matchingResponse = text ? await findAutomationResponse('message', text) : null;
    result = matchingResponse?.flow
      ? matchingResponse
      : await findWelcomeResponse(state, now) || matchingResponse;
  } else {
    result = await findWelcomeResponse(state, now) || (text ? await findAutomationResponse('message', text) : null);
  }
  if (!result) {
    await recordCustomerMessage(connectionId, Number(chatId), now);
    if (state?.testMode === true && settings.enabled) {
      await api.sendMessage({
        ...sendTarget,
        text: 'Secretary test mode is on, but no active step matched this message. Try a configured trigger phrase or add a welcome/fallback response.',
        disable_web_page_preview: true,
      });
      await recordBotMessage(connectionId, Number(chatId), new Date());
    }
    return;
  }

  const responseText = result.flow?.responseText || result.settings.fallbackResponse;
  const welcomePhotoFileId = result.settings?.welcomePhotoFileId || '';
  const mediaReference = result.flow ? secretaryFlowMedia(result.flow) : '';
  if (!responseText && !welcomePhotoFileId && !mediaReference) {
    await recordCustomerMessage(connectionId, Number(chatId), now);
    if (state?.testMode === true && settings.enabled) {
      await api.sendMessage({
        ...sendTarget,
        text: 'Secretary test mode is on, but the selected step has no response text. Add a response to this step and try again.',
        disable_web_page_preview: true,
      });
      await recordBotMessage(connectionId, Number(chatId), new Date());
    }
    return;
  }

  if (mediaReference) {
    const caption = renderTemplate(responseText, message);
    if (caption.length > 1024) throw new Error('Secretary photo caption exceeds Telegram’s 1024-character limit.');
    await api.sendPhoto({
      ...sendTarget,
      photo: await resolveSecretaryPhoto(mediaReference),
      ...(caption ? { caption } : {}),
      ...(result.flow ? { reply_markup: keyboard(result.flow) } : {}),
    });
  } else if (welcomePhotoFileId && result.flow?.id === result.settings?.welcomeFlowId) {
    const caption = renderTemplate(responseText, message);
    if (caption.length > 1024) throw new Error('Welcome photo caption exceeds Telegram’s 1024-character limit.');
    await api.sendPhoto({
      ...sendTarget,
      photo: welcomePhotoFileId,
      ...(caption ? { caption } : {}),
      ...(result.flow ? { reply_markup: keyboard(result.flow) } : {}),
    });
  } else {
    await api.sendMessage({
      ...sendTarget,
      text: renderTemplate(responseText, message),
      ...(result.flow ? { reply_markup: keyboard(result.flow) } : {}),
      disable_web_page_preview: true,
    });
  }

  await recordCustomerMessage(connectionId, Number(chatId), now);
  await recordBotMessage(connectionId, Number(chatId), new Date());
}
