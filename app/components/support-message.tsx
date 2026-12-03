'use client';
import {useEffect,useRef,useState} from 'react';
import {downloadSupportFile,type SupportAttachment,type SupportMessage} from '@/lib/support-client';
import {nativeSupportDownloads,saveSupportAttachment} from '@/lib/support-file-export';
import {safeSupportHtml} from '@/lib/support-rich-text';
function Attachment({file,admin,ticketId}:{file:SupportAttachment;admin:boolean;ticketId:string}){
 const [url,setUrl]=useState(''),[progress,setProgress]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);const active=useRef(true),objectUrl=useRef(''),content=useRef<Blob|null>(null);
 useEffect(()=>{active.current=true;return ()=>{active.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[]);
 const open=async()=>{if(busy)return;setBusy(true);setError('');try{const blob=await downloadSupportFile(admin,ticketId,file,()=>{if(active.current)setProgress('Loading attachment…');});if(active.current){content.current=blob;objectUrl.current=URL.createObjectURL(blob);setUrl(objectUrl.current);}}catch(err:any){if(active.current)setError(err?.message||'Attachment could not be loaded. Retry.');}finally{if(active.current){setBusy(false);setProgress('');}}};
 const save=async()=>{if(busy||!content.current)return;setBusy(true);setError('');setProgress('Choose where to save the attachment…');try{await saveSupportAttachment(content.current,file.name);if(active.current)setProgress('Attachment saved.');}catch(err:any){if(active.current){setError(err?.message||'Attachment could not be saved. Retry.');setProgress('');}}finally{if(active.current)setBusy(false);}};
 return <div className="support-attachment"><p>Attachment <small>({(file.size/1024).toFixed(1)} KB)</small></p>{!url?<button type="button" className="support-secondary" disabled={busy} onClick={()=>void open()}>{busy?'Loading attachment…':'Open attachment'}</button>:<>{file.contentType.startsWith('image/')?<img src={url} alt="Ticket attachment" />:file.contentType==='video/mp4'?<video controls controlsList={admin?undefined:'nodownload'} playsInline preload="metadata" src={url}/>:null}{admin&&(nativeSupportDownloads()?<button type="button" className="support-secondary" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save file'}</button>:<a href={url} download={file.name} className="support-secondary">Download file</a>)}</>}{progress&&<p role="status">{progress}</p>}{error&&<p role="alert">{error}</p>}</div>;
}
export default function SupportMessageBody({message,admin,ticketId}:{message:SupportMessage;admin:boolean;ticketId:string}){
 return <>{message.bodyHtml?<div className="support-formatted" dangerouslySetInnerHTML={{__html:safeSupportHtml(message.bodyHtml)}}/>:message.body?<p>{message.body}</p>:null}{message.attachments?.map(file=><Attachment key={file.id} file={file} admin={admin} ticketId={ticketId}/>)}</>;
}
