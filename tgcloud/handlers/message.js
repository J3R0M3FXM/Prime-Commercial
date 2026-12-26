import { recordTraffic } from '../lib/visitor-traffic.js';
import secretary from './business_message.js';

// Channel direct messages arrive as ordinary message updates. Other chats are ignored.
export default async function (message) {
  if(!message || message.business_connection_id) return;
  if(!message.direct_messages_topic){
    if(!message.sender_chat && !message.via_bot){
      const event=message.text?.startsWith('/start')?'Start':message.text?.startsWith('/')?'Command':message.text?'Message':'Media or Other';
      await recordTraffic('Bot',event,message.from);
    }
    return;
  }
  return await secretary(message);
}
