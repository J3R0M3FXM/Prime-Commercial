import { recordTraffic } from '../lib/visitor-traffic.js';
import {
  answerSecretaryCallback,
  buildSecretaryAction,
  executeSecretaryAction,
  findButton,
  getAutomationFlows,
  getAutomationChatState,
  getAutomationSettings,
  getSecretaryChannelContext,
  shouldStartAutomation,
  keyboard,
  parseSecretaryCallback,
  renderTemplate,
} from '../lib/telegram-automation.js';

export default async function (callback) {
  const data = String(callback?.data || '');
  // Always close Telegram's loading indicator first, including ignored callbacks.
  await answerSecretaryCallback(callback.id);

  await recordTraffic(parseSecretaryCallback(data)||data.startsWith('auto:')?'Secretary':'Bot','Button Click',callback.from);
  const message = callback.message;
  if (!message) return;
  const secretary = parseSecretaryCallback(data);
  const legacy = data.startsWith('auto:');
  if (!secretary && !legacy) return;

  if (!callback.business_connection_id && !Number.isSafeInteger(callback.from?.id)) return;
  const channel = callback.business_connection_id ? null : await getSecretaryChannelContext(message, callback.from?.id);
  const connectionId = callback.business_connection_id || channel?.connectionId;
  if (!connectionId) return;
  if (channel) {
    const settings = await getAutomationSettings();
    const state = await getAutomationChatState(connectionId, channel.chatId);
    if (!settings.enabled || !shouldStartAutomation(state, new Date())) return;
  }

  let flowId = '';
  let buttonId = '';
  let parsedType = 'text';
  if (secretary) {
    flowId = secretary.flowId;
    buttonId = secretary.buttonId;
    parsedType = secretary.type;
  } else {
    const parts = data.split(':');
    flowId = parts[1] || '';
    buttonId = parts.slice(2).join(':');
  }

  const flows = await getAutomationFlows();
  const flow = flows.find((item) => item.id === flowId && item.active);
  const button = findButton(flow, buttonId);
  if (!flow || !button) return;

  const configuredAction = String(button.action || '').toLowerCase();
  const effectiveAction = parsedType === 'auto'
    ? (['flow', 'reply', 'media', 'caption', 'markup'].includes(configuredAction) ? configuredAction : 'reply')
    : parsedType;

  const context = { callback, connectionId, message: channel?.message || message, ...(channel ? { sendTarget: channel.sendTarget } : {}) };
  const templateMessage = context.message;
  if (effectiveAction === 'flow') {
    const targetId = String(button.targetFlowId || '').trim();
    const targetFlow = flows.find((item) => item.id === targetId && item.active);
    if (!targetFlow) return;
    await executeSecretaryAction(context, {
      type: 'text',
      text: renderTemplate(targetFlow.responseText || '', templateMessage),
      replyMarkup: keyboard(targetFlow),
    });
    return;
  }

  const actionType = ['media', 'caption', 'markup', 'text'].includes(effectiveAction)
    ? effectiveAction
    : 'text';
  const action = buildSecretaryAction(button, actionType, templateMessage, flow);
  await executeSecretaryAction(context, action);
}
