import { db, EndpointError } from 'sdk';

const text=(value,max)=>String(value??'').trim().slice(0,max);
const fail=(message,code='INVALID_INPUT')=>{throw new EndpointError(message,{code});};
const statuses=['open','waiting_customer','resolved','closed'];
const tags=new Set(['p','div','br','strong','b','em','i','u','s','blockquote','h2','h3','h4','ul','ol','li','table','thead','tbody','tr','th','td','a','code','pre']);
const types=['image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain','video/mp4'];
const PART=196608,MAX_FILE=5*1024*1024;
const SELECT=`SELECT t.id,t.owner_telegram_id,t.customer_name,t.subject,t.category,t.order_id,t.status,t.version,t.staff_seen_version,t.customer_seen_version,t.last_message,t.created_at,t.updated_at,json_array_length(t.messages) AS message_count,o.order_number FROM support_tickets t LEFT JOIN orders o ON o.id=t.order_id`;
const escape=value=>value.replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function sanitizeSupportHtml(input){
  const html=String(input??'').replace(/<(script|style|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  let out='',at=0;const pattern=/<!--[\s\S]*?-->|<[^>]*>/g;let match;
  while((match=pattern.exec(html))){out+=escape(html.slice(at,match.index));at=pattern.lastIndex;
    const tag=match[0].match(/^<(\/?)([a-z][a-z0-9]*)\b[^>]*>$/i);if(!tag||!tags.has(tag[2].toLowerCase()))continue;
    const name=tag[2].toLowerCase();if(tag[1]){if(name!=='br')out+='</'+name+'>';continue;}
    if(name==='a'){const href=match[0].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);const value=href?.[1]||href?.[2]||href?.[3]||'';
      if(/^(https?:\/\/|mailto:)[^\s<>"']+$/i.test(value))out+='<a href="'+value.replace(/&/g,'&amp;')+'" target="_blank" rel="noopener noreferrer">';
    }else out+='<'+name+'>';
  }return (out+escape(html.slice(at))).trim();
}
function htmlText(html){return html.replace(/<(?:br\s*\/?|\/(?:p|div|li|h[234]|blockquote|pre))>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&(?:nbsp|amp|lt|gt|quot|#39|#\d+|#x[0-9a-f]+);/gi,value=>{
 const named={'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"};if(named[value.toLowerCase()])return named[value.toLowerCase()];const n=value[2].toLowerCase()==='x'?parseInt(value.slice(3,-1),16):Number(value.slice(2,-1));return n>0&&n<=1114111?String.fromCodePoint(n):'';
}).trim();}
function summary(row,admin){return {id:row.id,subject:row.subject,category:row.category,orderId:row.order_id||'',...(row.order_number?{orderNumber:row.order_number}:{}),status:row.status,version:Number(row.version),lastMessage:row.last_message,createdAt:Number(row.created_at)*1000,updatedAt:Number(row.updated_at)*1000,unread:Number(row.version)>Number(admin?row.staff_seen_version:row.customer_seen_version),...(admin?{customerName:row.customer_name}:{} )};}
async function detail(row,admin,before){
 const end=before===undefined?Number(row.message_count):Number(before);if(!Number.isInteger(end)||end<0||end>Number(row.message_count))fail('Invalid conversation page.');
 const start=Math.max(0,end-20);
 const rows=await db.all('SELECT j.value FROM support_tickets t,json_each(t.messages) j WHERE t.id=:id AND j.key>=:start AND j.key<:end ORDER BY j.key',{':id':row.id,':start':start,':end':end});
 return {...summary(row,admin),messages:rows.map(item=>JSON.parse(item.value)),messagesBefore:start||null,messageCount:Number(row.message_count)};
}
async function ensureFiles(){
 if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='support_ticket_attachments'"))await db.run(`CREATE TABLE IF NOT EXISTS support_ticket_attachments(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,name TEXT NOT NULL,content_type TEXT NOT NULL,size INTEGER NOT NULL,content_base64 TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL)`);
}
function fileMeta(row){return {id:row.id,name:row.name,contentType:row.content_type,size:Number(row.size)};}
async function uploadedFiles(ids,owner){
 if(ids===undefined)return [];if(!Array.isArray(ids)||ids.length>3||new Set(ids).size!==ids.length)fail('Attach up to three files.');if(!ids.length)return [];
 await ensureFiles();const files=[];
 for(const id of ids){if(!/^[a-f0-9]{32}$/.test(String(id)))fail('Invalid attachment.');const row=await db.get('SELECT id,name,content_type,size,length(content_base64) AS received FROM support_ticket_attachments WHERE id=:id AND owner_id=:owner',{':id':id,':owner':owner});if(!row||Number(row.received)!==Math.ceil(Number(row.size)/3)*4)fail('An attachment is incomplete. Retry its upload.','ATTACHMENT_INCOMPLETE');files.push(fileMeta(row));}return files;
}
function decodeFilePart(value){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 const raw=value.replace(/=+$/,'');if(value.length%4||raw.length%4===1)return null;
 const output=new Uint8Array(Math.floor(raw.length*3/4));let buffer=0,bits=0,offset=0;
 for(const character of raw){const digit=alphabet.indexOf(character);if(digit<0)return null;buffer=(buffer<<6)|digit;bits+=6;if(bits>=8){bits-=8;output[offset++]=(buffer>>bits)&255;buffer&=(1<<bits)-1;}}
 if(bits&&buffer!==0)return null;return output.subarray(0,offset);
}
function matchesType(bytes,type){
 const data=String.fromCharCode(...bytes.subarray(0,16));
 if(type==='image/jpeg')return data.charCodeAt(0)===255&&data.charCodeAt(1)===216&&data.charCodeAt(2)===255;
 if(type==='image/png')return data.startsWith('\x89PNG\r\n\x1a\n');
 if(type==='image/gif')return /^GIF8[79]a/.test(data);
 if(type==='image/webp')return data.startsWith('RIFF')&&data.slice(8,12)==='WEBP';
 if(type==='application/pdf')return data.startsWith('%PDF-');
 if(type==='video/mp4')return data.slice(4,8)==='ftyp';
 return type==='text/plain'&&!bytes.includes(0);
}
async function upload(input,owner){
 const id=String(input.attachmentId||'');if(!/^[a-f0-9]{32}$/.test(id))fail('Invalid attachment ID.');
 if(input.action==='uploadStart'){
  let name=text(input.name,120).replace(/[\\/\x00-\x1f<>:"|?*]/g,'_'),type=String(input.contentType||''),size=Number(input.size);
  if(!name||!types.includes(type)||!Number.isInteger(size)||size<1||size>MAX_FILE)fail('Use JPG, PNG, WEBP, GIF, PDF, TXT or MP4 files up to 5 MB.');
  const extensions={'image/jpeg':['jpg','jpeg'],'image/png':['png'],'image/gif':['gif'],'image/webp':['webp'],'application/pdf':['pdf'],'text/plain':['txt'],'video/mp4':['mp4']};
  if(!extensions[type].includes(name.split('.').pop().toLowerCase()))name=name.slice(0,110)+'.'+extensions[type][0];
  await ensureFiles();
  await db.run("DELETE FROM support_ticket_attachments AS a WHERE a.owner_id=:owner AND a.created_at<unixepoch()-86400 AND NOT EXISTS(SELECT 1 FROM support_tickets t,json_each(t.messages) m,json_each(m.value,'$.attachments') f WHERE json_extract(f.value,'$.id')=a.id)",{':owner':owner});
  await db.run("INSERT INTO support_ticket_attachments(id,owner_id,name,content_type,size,created_at) VALUES(:id,:owner,:name,:type,:size,unixepoch()) ON CONFLICT(id) DO NOTHING",{':id':id,':owner':owner,':name':name,':type':type,':size':size});
  const row=await db.get('SELECT id,owner_id,name,content_type,size,length(content_base64) AS received FROM support_ticket_attachments WHERE id=:id',{':id':id});
  if(row.owner_id!==owner||row.name!==name||row.content_type!==type||Number(row.size)!==size)fail('Upload ID conflict.','REQUEST_CONFLICT');
  return {attachment:fileMeta(row),received:Number(row.received),chunkBytes:PART};
 }
 await ensureFiles();
 const row=await db.get('SELECT id,content_type,size,length(content_base64) AS received FROM support_ticket_attachments WHERE id=:id AND owner_id=:owner',{':id':id,':owner':owner});if(!row)fail('Attachment not found.','NOT_FOUND');
 const index=Number(input.index),data=String(input.data||''),start=index*(PART/3*4),expected=Math.min(PART/3*4,Math.ceil(Number(row.size)/3)*4-start);
 if(!Number.isInteger(index)||index<0||expected<=0||data.length!==expected||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))fail('Invalid attachment part.');
 const bytes=decodeFilePart(data);if(!bytes)fail('Invalid attachment data.');
 if(bytes.length!==Math.min(PART,Number(row.size)-index*PART)||(index===0&&!matchesType(bytes,row.content_type)))fail('The attachment content does not match its file type.');
 if(start<Number(row.received)){
  const prior=await db.get('SELECT substr(content_base64,:start,:length) AS data FROM support_ticket_attachments WHERE id=:id',{':id':id,':start':start+1,':length':data.length});if(prior.data!==data)fail('Upload part conflict.','REQUEST_CONFLICT');
 }else{
  if(start!==Number(row.received))fail('Retry the missing attachment part.','ATTACHMENT_INCOMPLETE');
  await db.run('UPDATE support_ticket_attachments SET content_base64=content_base64||:data WHERE id=:id AND owner_id=:owner AND length(content_base64)=:start',{':id':id,':owner':owner,':data':data,':start':start});
  const saved=await db.get('SELECT substr(content_base64,:start,:length) AS data FROM support_ticket_attachments WHERE id=:id',{':id':id,':start':start+1,':length':data.length});if(saved?.data!==data)fail('Upload part changed. Retry the same file.','REQUEST_CONFLICT');
 }
 return {uploaded:true};
}
async function messageContent(input,owner){
 const files=await uploadedFiles(input.attachments,owner);let body=String(input.body??'').trim(),bodyHtml='';
 if(input.bodyHtml!==undefined){if(typeof input.bodyHtml!=='string'||input.bodyHtml.length>24000)fail('Formatted message is too long.');bodyHtml=sanitizeSupportHtml(input.bodyHtml);if(bodyHtml.length>12000)fail('Formatted message is too long.');body=htmlText(bodyHtml);}
 if(body.length>4000||(!body&&files.length===0))fail('Enter a message or attach a file (up to 4,000 text characters).');
 return {body,...(bodyHtml?{bodyHtml}:{}),...(files.length?{attachments:files}:{})};
}
function sameContent(prior,current){return prior?.body===current.body&&(prior?.bodyHtml||'')===(current.bodyHtml||'')&&JSON.stringify((prior?.attachments||[]).map(file=>file.id))===JSON.stringify((current.attachments||[]).map(file=>file.id));}
export async function handleSupport(input,actor,admin=false){
 const action=text(input?.action,30),id=text(input?.id,100),owner=String(actor.id);
 if(['uploadStart','uploadChunk'].includes(action))return upload(input,owner);
 if(action==='list'){
  const status=text(input.status,30);if(status&&!statuses.includes(status))fail('Invalid ticket status.');const cursor=input.cursor;
  const params={':owner':owner,':admin':admin?1:0,':status':status,':cursorTime':Math.floor(Number(cursor?.updatedAt||0)/1000),':cursorId':text(cursor?.id,100)};
  const rows=await db.all(SELECT.replace(',json_array_length(t.messages) AS message_count','')+` WHERE (:admin=1 OR t.owner_telegram_id=:owner) AND (:status='' OR t.status=:status) AND (:cursorTime=0 OR t.updated_at<:cursorTime OR (t.updated_at=:cursorTime AND t.id<:cursorId)) ORDER BY t.updated_at DESC,t.id DESC LIMIT 31`,params);
  const totals=await db.get("SELECT count(*) AS total,coalesce(sum(CASE WHEN version>CASE WHEN :admin=1 THEN staff_seen_version ELSE customer_seen_version END THEN 1 ELSE 0 END),0) AS unread FROM support_tickets WHERE (:admin=1 OR owner_telegram_id=:owner) AND (:status='' OR status=:status)",{':owner':owner,':admin':admin?1:0,':status':status});
  const page=rows.slice(0,30),last=page.at(-1);return {tickets:page.map(row=>summary(row,admin)),total:Number(totals.total),unread:Number(totals.unread),nextCursor:rows.length>30?{updatedAt:Number(last.updated_at)*1000,id:last.id}:null};
 }
 if(action==='create'){
  if(admin)fail('Customer tickets must be created from the customer account.');
  const request=text(input.requestId,100),subject=text(input.subject,160),category=text(input.category,30),orderId=text(input.orderId,100);
  if(!/^[a-zA-Z0-9_-]{16,100}$/.test(request)||subject.length<3||!['general','order','payment','delivery','product','account'].includes(category))fail('Enter a question and message.');
  const content=await messageContent(input,owner);if(content.body.length<3&&!content.attachments?.length)fail('Enter at least three message characters or attach a file.');
  if(orderId&&!await db.get('SELECT id FROM orders WHERE id=:id AND tg_user_id=:owner',{':id':orderId,':owner':owner}))fail('Linked order not found.','NOT_FOUND');
  const ticketId='ticket-'+owner+'-'+request,existing=await db.get(SELECT+' WHERE t.id=:id',{':id':ticketId});
  if(existing){const first=await db.get("SELECT json_extract(messages,'$[0]') AS value FROM support_tickets WHERE id=:id",{':id':ticketId});if(existing.subject!==subject||existing.category!==category||(existing.order_id||'')!==orderId||!sameContent(JSON.parse(first.value),content))fail('This request ID was already used.','REQUEST_CONFLICT');return {ticket:await detail(existing,false)};}
  const messages=JSON.stringify([{id:request,role:'customer',type:'message',...content,createdAt:Date.now()}]);
  await db.run(`INSERT INTO support_tickets(id,owner_telegram_id,customer_name,request_key,subject,category,order_id,status,messages,version,customer_seen_version,staff_seen_version,last_message,created_at,updated_at) VALUES(:id,:owner,:name,:request,:subject,:category,:order,'open',:messages,1,1,0,:body,unixepoch(),unixepoch()) ON CONFLICT(id) DO NOTHING`,{':id':ticketId,':owner':owner,':name':text(actor.first_name||actor.username||'PRIME Member',100),':request':request,':subject':subject,':category':category,':order':orderId||null,':messages':messages,':body':content.body||'Attachment: '+content.attachments[0].name});
  const saved=await db.get(SELECT+' WHERE t.id=:id',{':id':ticketId});
  const first=await db.get("SELECT json_extract(messages,'$[0]') AS value FROM support_tickets WHERE id=:id",{':id':ticketId});if(saved.subject!==subject||saved.category!==category||(saved.order_id||'')!==orderId||!sameContent(JSON.parse(first.value),content))fail('This request ID was already used.','REQUEST_CONFLICT');return {ticket:await detail(saved,false)};
 }
 const row=await db.get(SELECT+' WHERE t.id=:id AND (:admin=1 OR t.owner_telegram_id=:owner)',{':id':id,':owner':owner,':admin':admin?1:0});if(!row)fail('Ticket not found.','NOT_FOUND');
 if(action==='attachmentContent'){
  const fileId=String(input.attachmentId||'');if(!/^[a-f0-9]{32}$/.test(fileId))fail('Attachment not found.','NOT_FOUND');
  const linked=await db.get("SELECT f.value FROM support_tickets t,json_each(t.messages) m,json_each(m.value,'$.attachments') f WHERE t.id=:id AND json_extract(f.value,'$.id')=:file LIMIT 1",{':id':id,':file':fileId});if(!linked)fail('Attachment not found.','NOT_FOUND');
  const file=JSON.parse(linked.value),index=Number(input.index||0),count=Math.ceil(file.size/PART);if(!Number.isInteger(index)||index<0||index>=count)fail('Invalid attachment part.');
  const part=await db.get('SELECT substr(content_base64,:start,:length) AS data FROM support_ticket_attachments WHERE id=:file AND length(content_base64)=:expected',{':file':fileId,':start':index*(PART/3*4)+1,':length':PART/3*4,':expected':Math.ceil(file.size/3)*4});if(!part?.data)fail('Attachment is unavailable.','NOT_FOUND');return {...file,data:part.data,index,chunkCount:count};
 }
 if(action==='detail'){
  await db.run(`UPDATE support_tickets SET ${admin?'staff_seen_version':'customer_seen_version'}=:version WHERE id=:id AND version=:version`,{':id':id,':version':Number(row.version)});const ticket=await detail(row,admin,input.before);ticket.unread=false;return {ticket};
 }
 if(!['reply','status'].includes(action))fail('Unsupported ticket action.');
 const request=text(input.requestId,100),next=action==='status'?text(input.status,30):(admin?'waiting_customer':'open');
 if(action==='status'&&!admin&&!['open','closed'].includes(next))fail('Customers may only close or reopen their own tickets.','INVALID_STATUS');
 if(!/^[a-zA-Z0-9_-]{16,100}$/.test(request)||!statuses.includes(next))fail('Enter a valid message or status.');
 const content=action==='reply'?await messageContent(input,owner):{body:next};
 const old=await db.get("SELECT j.value FROM support_tickets t,json_each(t.messages) j WHERE t.id=:id AND json_extract(j.value,'$.id')=:request LIMIT 1",{':id':id,':request':request});
 if(old){const prior=JSON.parse(old.value);if(prior.type!==(action==='status'?'status':'message')||!sameContent(prior,content)||prior.role!==(admin?'staff':'customer'))fail('Request ID conflict.','REQUEST_CONFLICT');return {ticket:await detail(row,admin)};}
 if(action==='reply'&&row.status==='closed')fail('This ticket is closed. Open a new ticket.','TICKET_CLOSED');if(Number(row.message_count)>=500)fail('This conversation is full. Open a new ticket.','TICKET_FULL');
 const message={id:request,role:admin?'staff':'customer',type:action==='status'?'status':'message',...content,createdAt:Date.now()},version=Number(row.version)+1;
 await db.run(`UPDATE support_tickets SET messages=json_insert(messages,'$[#]',json(:message)),status=:status,version=:next,last_message=:body,updated_at=unixepoch(),${admin?'staff_seen_version':'customer_seen_version'}=:next WHERE id=:id AND version=:before`,{':message':JSON.stringify(message),':status':next,':next':version,':body':action==='status'?'Status: '+next:content.body||'Attachment: '+content.attachments[0].name,':id':id,':before':Number(row.version)});
 const confirmed=await db.get("SELECT j.value FROM support_tickets t,json_each(t.messages) j WHERE t.id=:id AND json_extract(j.value,'$.id')=:request LIMIT 1",{':id':id,':request':request});if(!confirmed)fail('Ticket changed. Retry your message.','TICKET_CHANGED');if(JSON.parse(confirmed.value).role!==(admin?'staff':'customer')||JSON.parse(confirmed.value).type!==(action==='status'?'status':'message')||!sameContent(JSON.parse(confirmed.value),content))fail('Request ID conflict.','REQUEST_CONFLICT');
 return {ticket:await detail(await db.get(SELECT+' WHERE t.id=:id',{':id':id}),admin)};
}
