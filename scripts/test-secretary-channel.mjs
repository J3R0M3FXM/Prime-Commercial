import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const calls = [], rows = new Map();
const settings = { id: 'default', enabled: true, welcomeFlowId: 'welcome', businessUserId: 111 };
const flows = [{ id: 'welcome', name: 'Welcome', active: true, triggerType: 'message', triggerValue: '', responseText: 'Hello {{name}}', buttons: [{ id: 'next', text: 'Inquiry', action: 'flow', targetFlowId: 'inquiry' }] },
  { id: 'inquiry', active: true, triggerType: 'callback', responseText: 'Inquiry for {{name}}', buttons: [{ id: 'back', text: 'Back', action: 'flow', targetFlowId: 'welcome' }] }];
const tables = Object.fromEntries(['telegramAutomationSettings', 'telegramAutomationFlows', 'telegramAutomationChats', 'mediaAssets', 'mediaAssetContents'].map(name => [name, new Proxy({ name }, { get: (obj, key) => key === 'name' ? obj.name : key })]));
const db = {
  select() { let table, predicates = []; const q = { from(t) { table = t.name; return q; }, where(...p) { predicates = p; return q; }, orderBy() { return q; }, limit() { return q; }, async all() { return table === 'telegramAutomationFlows' ? flows : [...rows.values()]; }, async get() { if (table === 'telegramAutomationSettings') return settings; return [...rows.values()].find(r => predicates.every(([key, value]) => r[key] === value)); } }; return q; },
  insert() { let values, updates; const q = { values(v) { values = v; return q; }, onConflictDoUpdate(v) { updates = v.set; return q; }, async run() { const key = `${values.businessConnectionId}/${values.chatId}`; rows.set(key, rows.has(key) ? { ...rows.get(key), ...updates } : values); } }; return q; },
};
let parent = -1005939483440, failSend = false;
const api = new Proxy({}, { get: (_, method) => async input => {
  calls.push({ method, ...input });
  if (method === 'getChat') return { id: input.chat_id, is_direct_messages: true, parent_chat: { id: parent } };
  if (failSend && method.startsWith('send')) throw Error('Telegram unavailable');
  return { message_id: 700 };
} });
const context = vm.createContext({ console, Date, TextEncoder, Uint8Array, ArrayBuffer });
const cache = new Map();
function synthetic(id, values) { const m = new vm.SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context, identifier: id }); cache.set(id, m); return m; }
synthetic('sdk', { api, db, InputFile: class {} });
synthetic('sdk/db', { eq: (key, value) => [key, value], asc: x => x, desc: x => x });
synthetic(path.resolve('tgcloud/schema.js'), tables);
async function load(id) { if (cache.has(id)) return cache.get(id); const m = new vm.SourceTextModule(readFileSync(id, 'utf8'), { context, identifier: id }); cache.set(id, m); await m.link((specifier, owner) => load(specifier.startsWith('.') ? path.resolve(path.dirname(owner.identifier), specifier) : specifier)); return m; }
const inbound = await load(path.resolve('tgcloud/handlers/message.js')); await inbound.evaluate();
const callbacks = await load(path.resolve('tgcloud/handlers/callback_query.js')); await callbacks.evaluate();
const business = cache.get(path.resolve('tgcloud/handlers/business_message.js')).namespace.default;
const engine = cache.get(path.resolve('tgcloud/lib/telegram-automation.js')).namespace;
const message = (user = 222, topic = user) => ({ message_id: 12, date: Math.floor(Date.now() / 1000), chat: { id: -100900, type: 'supergroup', is_direct_messages: true }, direct_messages_topic: { topic_id: topic, user: { id: user, first_name: `Customer ${user}` } }, from: { id: user, first_name: 'Sender' }, text: 'Hi' });
const incoming = inbound.namespace.default;
const sent = () => calls.filter(c => /^send|^edit/.test(c.method));
await incoming(message());
assert.equal(sent().length, 1); assert.equal(sent()[0].text, 'Hello Customer 222');
assert.equal(sent()[0].chat_id, -100900); assert.equal(sent()[0].direct_messages_topic_id, 222);
assert.equal('business_connection_id' in sent()[0], false);
assert.equal(sent()[0].reply_markup.inline_keyboard[0][0].callback_data, 'sec:welcome:next');
await incoming(message()); assert.equal(sent().length, 1, '12-hour cooldown suppresses repeated welcome');
await incoming(message(333)); assert.equal(sent().length, 2, 'Customer welcome clocks are independent');
const state = () => rows.get('channel:-100900:222/222');
state().lastBotMessageAt = new Date(Date.now() - 12 * 3600_000 - 1);
await incoming(message()); assert.equal(sent().length, 3, 'Welcome returns after 12 hours');
const callback = () => ({ id: 'query', from: { id: 222 }, message: { ...message(), from: { id: 8830494959, is_bot: true }, text: 'Welcome' }, data: 'sec:welcome:next' });
const beforeMenuClock = state().lastBotMessageAt;
await callbacks.namespace.default(callback());
assert.equal(state().lastBotMessageAt, beforeMenuClock, 'Menu edits preserve the existing welcome clock');
assert.equal(sent().at(-1).method, 'editMessageText'); assert.equal(sent().at(-1).text, 'Inquiry for Customer 222');
assert.equal('business_connection_id' in sent().at(-1), false); assert.equal('direct_messages_topic_id' in sent().at(-1), false, 'Edits use chat and message ID');
await engine.setAutomationChatPaused('channel:-100900:222', 222, true);
let count = sent().length;
await incoming(message()); await callbacks.namespace.default(callback()); assert.equal(sent().length, count, 'Pause blocks messages and channel callbacks');
await incoming(message(444)); assert.equal(sent().length, count + 1, 'Pause does not affect other customers');
await engine.setAutomationChatPaused('channel:-100900:222', 222, false);
await callbacks.namespace.default(callback()); assert.equal(sent().length, count + 2, 'Resume restores buttons');
count = sent().length;
await callbacks.namespace.default({ ...callback(), from: { id: 333 } }); assert.equal(sent().length, count, 'Cannot operate another customer topic');
settings.enabled = false; await incoming(message(555)); await callbacks.namespace.default(callback()); assert.equal(sent().length, count); settings.enabled = true;
parent = -100999; await incoming(message(555)); await callbacks.namespace.default(callback()); assert.equal(sent().length, count, 'Only PRIME channel is accepted'); parent = -1005939483440;
await incoming({ ...message(555), from: { id: 8830494959, is_bot: true } });
await incoming({ ...message(555), sender_chat: { id: parent } });
await incoming({ chat: { id: 555, type: 'private' }, from: { id: 555 }, text: 'Hi' });
assert.equal(sent().length, count, 'Bot, staff channel replies, ordinary private/group messages are ignored');
await incoming(message(111)); assert.equal(sent().length, count + 1, 'Business owner can independently act as channel test customer');
failSend = true; await assert.rejects(incoming(message(666)), /Telegram unavailable/);
assert.equal(rows.has('channel:-100900:666/666'), false, 'Failed welcome does not consume cooldown'); failSend = false;
await incoming(message(666)); assert.ok(rows.get('channel:-100900:666/666').lastBotMessageAt);
const businessMessage = { chat: { id: 222 }, business_connection_id: 'existing-business', from: { id: 222, first_name: 'Existing' }, text: 'Hi' };
await business(businessMessage); assert.equal(sent().at(-1).business_connection_id, 'existing-business'); assert.equal(sent().at(-1).chat_id, 222);
assert.equal('direct_messages_topic_id' in sent().at(-1), false); assert.ok(rows.has('existing-business/222'));
count = sent().length; await business({ ...businessMessage, from: { id: 111 } }); assert.equal(sent().length, count, 'Existing business owner reply ignored');
await engine.recordHumanTakeover('existing-business', 222, new Date()); assert.equal(engine.shouldStartAutomation(rows.get('existing-business/222'), new Date()), true, 'Existing takeover timestamp remains non-blocking');
settings.fallbackEnabled = true; settings.fallbackResponse = 'Fallback';
await incoming(message()); assert.equal(sent().at(-1).text, 'Fallback'); settings.fallbackEnabled = false;
flows.push({ id: 'price', active: true, triggerType: 'message', triggerValue: 'price', matchMode: 'exact', responseText: 'Prices', buttons: [] });
await incoming({ ...message(), text: 'price' }); assert.equal(sent().at(-1).text, 'Prices'); flows.pop();
// All send variants keep the same destination; edits deliberately omit the topic parameter.
flows[0].buttons.push({ id: '__secretary_step_media__', mediaUrl: 'https://example.com/welcome.png' });
await incoming(message(777)); assert.equal(sent().at(-1).method, 'sendPhoto'); assert.equal(sent().at(-1).direct_messages_topic_id, 777); assert.equal(sent().at(-1).caption, 'Hello Customer 777');
flows[0].buttons.pop(); settings.welcomePhotoFileId = 'existing-telegram-file';
await incoming(message(888)); assert.equal(sent().at(-1).photo, 'existing-telegram-file'); assert.equal(sent().at(-1).direct_messages_topic_id, 888); settings.welcomePhotoFileId = '';
const route = await engine.getSecretaryChannelContext(message());
await engine.executeSecretaryAction({ ...route, message: callback().message }, { type: 'media', media: { type: 'photo', media: 'https://example.com/menu.png' } });
assert.equal(sent().at(-1).method, 'editMessageMedia'); assert.equal('business_connection_id' in sent().at(-1), false);
const beforeInvalid = sent().length; await callbacks.namespace.default({ ...callback(), from: undefined }); assert.equal(sent().length, beforeInvalid);
assert.equal(calls.filter(c => c.method === 'answerCallbackQuery').length, 7, 'Every callback spinner is answered, including paused or rejected actions');
console.log('PASS: real handlers, channel allowlist, customer isolation, welcome/buttons, 12h cooldown, pause/resume, disabled engine, staff/bot loop prevention, failed-send recovery and existing business compatibility.');
