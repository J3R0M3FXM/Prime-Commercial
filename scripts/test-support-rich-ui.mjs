import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'rolldown';
import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url),dom=new JSDOM('<div id="root"></div>',{url:'https://local.example'});
for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const calls=[],stored=new Map();let fail=true;
globalThis.__supportRichCall=async(name,input)=>{calls.push({name,input});if(input.action==='uploadStart'){if(!stored.has(input.attachmentId))stored.set(input.attachmentId,{...input,data:''});return {received:stored.get(input.attachmentId).data.length,chunkBytes:196608};}if(input.action==='uploadChunk'){if(fail){fail=false;throw Error('Network interrupted');}stored.get(input.attachmentId).data+=input.data;return {ok:true};}if(input.action==='attachmentContent'){const file=stored.get(input.attachmentId);return {id:input.attachmentId,name:file.name,size:file.size,contentType:file.contentType,index:input.index,chunkCount:1,data:file.data};}throw Error('Unexpected action');};
const bundle=await build({input:"virtual-support-test",platform:'node',write:false,tsconfig:false,transform:{jsx:{runtime:'automatic'}},resolve:{alias:{'@':process.cwd()}},onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},plugins:[{name:'fixtures',resolveId(id){if(id==='virtual-support-test')return '\0entry';if(id==='react'||id.startsWith('react/'))return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id==='lucide-react')return '\0icons';if(id.endsWith('.css'))return '\0css';if(id.includes('telegram-serverless-client'))return '\0bridge';},load(id){if(id==='\0icons')return 'export const ArrowLeft=()=>null,Headphones=()=>null,Loader2=()=>null,Plus=()=>null,RefreshCw=()=>null,Send=()=>null,X=()=>null;';if(id==='\0css')return '';if(id==='\0entry')return "export {default as MessageBody} from '@/app/components/support-message';export {default as Tickets} from '@/app/components/support-tickets';export {default as Composer} from '@/app/components/support-composer';export * from '@/lib/support-client';export * from '@/lib/support-rich-text';";if(id==='\0bridge')return 'export const callServerless=(name,input)=>globalThis.__supportRichCall(name,input);';}}],output:{format:'esm'}});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.output[0].code).toString('base64'));
const {createElement:h,act,useState}=await import('react'),{createRoot}=await import('react-dom/client');
const root=createRoot(document.getElementById('root'));let state;
function Harness(){const [value,setValue]=useState(''),[files,setFiles]=useState([]);state={value,files};return h(api.Composer,{value,onChange:setValue,files,onFiles:setFiles,disabled:false,label:'Message'});}
await act(async()=>root.render(h(Harness)));
for(const label of ['Bold','Italic','Underline','Strikethrough','Heading','Quote','Bullet list','Numbered list','Code','Clear formatting'])assert.ok(document.querySelector(`[aria-label="${label}"]`));
const editor=document.querySelector('[contenteditable]');
await act(async()=>{editor.innerHTML='<p>Hello <strong>support</strong></p>';editor.dispatchEvent(new Event('input',{bubbles:true}));});
assert.match(state.value,/<strong>support/);
const file=new File(['Private document'],'evidence.txt',{type:'text/plain'}),picker=document.querySelector('input[type=file]');
await act(async()=>{Object.defineProperty(picker,'files',{value:[file],configurable:true});picker.dispatchEvent(new Event('change',{bubbles:true}));});
assert.equal(state.files.length,1);assert.doesNotMatch(document.body.textContent,/evidence.txt/);assert.match(document.body.textContent,/Attachment 1/);
const originalId=state.files[0].id;
await assert.rejects(()=>api.uploadSupportFiles(false,state.files,()=>{}),/Network interrupted/);
assert.equal(state.files[0].id,originalId);assert.match(state.value,/support/);
assert.deepEqual(await api.uploadSupportFiles(false,state.files,()=>{}),[originalId]);
const chunks=calls.filter(c=>c.input.action==='uploadChunk').length;
await api.uploadSupportFiles(false,state.files,()=>{});assert.equal(calls.filter(c=>c.input.action==='uploadChunk').length,chunks,'completed uploads must not repeat on retry');
const attachment={id:originalId,name:file.name,size:file.size,contentType:file.type};
for(const admin of [false,true]){const blob=await api.downloadSupportFile(admin,'ticket-test',attachment,()=>{});assert.equal(await blob.text(),'Private document');assert.equal(calls.at(-1).name,admin?'manageSupportTickets':'supportTickets');}
const clean=api.safeSupportHtml('<p onclick="alert(1)"><strong>safe</strong><img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://example.com">good</a></p><table><tr><td>cell</td></tr></table>');
assert.match(clean,/<strong>safe/);assert.match(clean,/<table>/);assert.match(clean,/href="https:\/\/example.com"/);assert.doesNotMatch(clean,/<script|<img|onclick|onerror|javascript:/i);

for(const admin of [false,true]){
 await act(async()=>root.render(h(api.MessageBody,{key:'attachment-'+admin,admin,ticketId:'ticket-test',message:{id:'attachment-message',body:'',type:'message',role:'staff',createdAt:Date.now(),attachments:[attachment]}})));
 assert.doesNotMatch(document.body.textContent,/evidence.txt/);
 await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Open attachment').click());
 assert.equal(Boolean(document.querySelector('a[download]')),admin,'Only Admin may see a file download control');
 assert.doesNotMatch(document.body.textContent,/evidence.txt/);
}
let saved,createFailed=false;const mutations=[];
globalThis.__supportRichCall=async(name,input)=>{
 if(name==='getMyOrders')return [];
 if(input.action==='list')return {tickets:saved?[saved]:[],total:saved?1:0,unread:0,nextCursor:null};
 if(input.action==='detail')return {ticket:saved};
 if(input.action==='create'){mutations.push(input);saved={id:'ticket-fixture',subject:input.subject,category:input.category,status:'open',version:1,lastMessage:'Help',updatedAt:Date.now(),createdAt:Date.now(),customerName:'Test',messages:[{id:input.requestId,role:'customer',type:'message',body:input.body,bodyHtml:input.bodyHtml,createdAt:Date.now()}]};if(!createFailed){createFailed=true;throw Error('Response interrupted');}return {ticket:saved};}
 throw Error('Unexpected ticket action');
};
await act(async()=>root.render(h(api.Tickets,{key:'customer'})));
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);
await act(async()=>button('New Ticket').click());
const subject=document.querySelector('input[maxlength="120"]');
await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(subject,'Formatted request');subject.dispatchEvent(new Event('input',{bubbles:true}));const node=document.querySelector('[contenteditable]');node.innerHTML='<p><b>Help please</b></p>';node.dispatchEvent(new Event('input',{bubbles:true}));});
await act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
assert.match(document.body.textContent,/Response interrupted/);assert.equal(subject.value,'Formatted request');assert.match(document.querySelector('[contenteditable]').innerHTML,/<b>Help please/);
await act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
assert.equal(mutations.length,2);assert.equal(mutations[0].requestId,mutations[1].requestId);assert.ok(document.querySelector('.support-message b'));
for(const admin of [true,false]){await act(async()=>root.render(h(api.Tickets,{admin,key:String(admin)})));await act(async()=>document.querySelector('.support-ticket-card').click());assert.ok(document.querySelector(`[aria-label="${admin?'Reply to Customer':'Your Reply'} formatting"]`));assert.ok(document.querySelector('input[type=file]'));assert.ok(document.querySelector('.support-message b'));}
await act(async()=>root.unmount());dom.window.close();
console.log('Support rich UI: formatting controls, selected drafts, upload recovery without retransmission, role-specific downloads and safe rich rendering passed.');
