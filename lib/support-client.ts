import { callServerless } from "./telegram-serverless-client";

export type TicketStatus = "open" | "waiting_customer" | "resolved" | "closed";
export type SupportAttachment = {id:string;name:string;contentType:string;size:number};
export type SupportDraftAttachment = {id:string;file:File};
export type SupportMessage = { id: string; role: "customer" | "staff"; body: string; bodyHtml?:string; attachments?:SupportAttachment[]; type: "message" | "status"; createdAt: number };
export type SupportTicket = { id: string; subject: string; category: string; orderId: string; orderNumber?: string; status: TicketStatus; version: number; lastMessage: string; createdAt: number; updatedAt: number; unread: boolean; customerName?: string; messagesBefore?:number|null; messageCount?:number; messages?: SupportMessage[] };
export type TicketPage = { tickets: SupportTicket[]; total: number; unread: number; nextCursor: { updatedAt: number; id: string } | null };
export const ticketStatusLabels: Record<TicketStatus, string> = { open: "Open", waiting_customer: "Awaiting Your Reply", resolved: "Resolved", closed: "Closed" };
export const supportPreview = () => import.meta.env?.VITE_UI_PREVIEW === "1";
export async function requestSupport<T = { ticket: SupportTicket }>(admin: boolean, input: Record<string, unknown>, timeoutMs=20_000): Promise<T> {
  if (supportPreview()) throw new Error("Support tickets require a verified Telegram session.");
  return await callServerless<T>(admin ? "manageSupportTickets" : "supportTickets", input, timeoutMs);
}

export function newSupportRequestId() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function supportFileType(file:File){
 const byExtension:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',pdf:'application/pdf',txt:'text/plain',mp4:'video/mp4'};
 return file.type || byExtension[file.name.split('.').at(-1)?.toLowerCase()||''] || '';
}
export async function uploadSupportFiles(admin:boolean,files:SupportDraftAttachment[],onProgress:(message:string)=>void){
 const ids:string[]=[];
 for(const [fileIndex,entry] of files.entries()){
  const {file,id}=entry;onProgress(`Uploading attachment ${fileIndex+1}…`);
  const start=await requestSupport<{received:number;chunkBytes:number}>(admin,{action:'uploadStart',attachmentId:id,name:file.name,contentType:supportFileType(file),size:file.size},60000);
  const chunks=Math.ceil(file.size/start.chunkBytes);const completed=Math.floor(start.received/(start.chunkBytes/3*4));
  if(start.received!==Math.ceil(file.size/3)*4)for(let index=completed;index<chunks;index++){
   const bytes=new Uint8Array(await file.slice(index*start.chunkBytes,(index+1)*start.chunkBytes).arrayBuffer());let binary='';for(let at=0;at<bytes.length;at+=0x8000)binary+=String.fromCharCode(...bytes.subarray(at,at+0x8000));
   await requestSupport(admin,{action:'uploadChunk',attachmentId:id,index,data:btoa(binary)},60000);
   onProgress(`Uploading attachment ${fileIndex+1} · ${Math.round((index+1)/chunks*100)}%`);
  }
  ids.push(id);
 }return ids;
}
export async function downloadSupportFile(admin:boolean,ticketId:string,file:SupportAttachment,onProgress:(message:string)=>void){
 const parts:Uint8Array[]=[];let total=0;
 for(let index=0;index<Math.ceil(file.size/196608);index++){
  onProgress('Loading attachment…');
  const result=await requestSupport<SupportAttachment&{index:number;chunkCount:number;data:string}>(admin,{action:'attachmentContent',id:ticketId,attachmentId:file.id,index},60000);
  if(result.id!==file.id||result.size!==file.size||result.contentType!==file.contentType||result.index!==index||result.chunkCount!==Math.ceil(file.size/196608))throw new Error('Attachment transfer changed. Retry the download.');
  const binary=atob(result.data),bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));total+=bytes.length;parts.push(bytes);
 }
 if(total!==file.size)throw new Error('Attachment transfer was incomplete. Retry the download.');
 return new Blob(parts as BlobPart[],{type:file.contentType});
}
