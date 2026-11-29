import secretary from './business_message.js';

// Channel direct messages arrive as ordinary message updates. Other chats are ignored.
export default async function (message) {
  if (!message?.direct_messages_topic || message.business_connection_id) return;
  return await secretary(message);
}
