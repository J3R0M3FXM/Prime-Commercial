import assert from 'node:assert/strict';
import { build } from 'rolldown';
import { resolve } from 'node:path';
const output = await build({ input: 'lib/r2-media-client.ts', platform: 'node', write: false, tsconfig: false, transform:{define:{'import.meta.env':'{}'}},
  plugins: [{name:'upload-runtime',resolveId(id){if(id==='@capacitor/core')return '\0capacitor';if(id.endsWith('secure-admin-auth'))return '\0auth';if(id.endsWith('telegram-serverless-client'))return '\0rpc';},load(id){if(id==='\0capacitor')return 'export const Capacitor={isNativePlatform:()=>false}';if(id==='\0auth')return 'export const readNativeAdminSession=async()=>""';if(id==='\0rpc')return 'export const callServerless=async()=>({})';}}],
  onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);}});
const generated=output;
const {uploadR2Video}=await import('data:text/javascript;base64,'+Buffer.from(generated.output[0].code).toString('base64'));
const stored=new Map();globalThis.localStorage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)};
globalThis.window={Telegram:{WebApp:{initData:'test',initDataUnsafe:{user:{id:123}}}}};
const max=200*1024*1024,part=10*1024*1024,id='a'.repeat(32),chunk=new Blob([new Uint8Array(part)]);
const marker=new Uint8Array(12);marker.set(Buffer.from('ftyp'),4);
const file={name:'boundary.mp4',type:'video/mp4',size:max,lastModified:1,slice(start,end){return start===0&&end===12?new Blob([marker]):chunk.slice(0,end-start);}};
let puts=[],complete,start=0,failOnce=true;
globalThis.fetch=async(url,options)=>{
 if(url.endsWith('/uploads/start')){start++;assert.equal(JSON.parse(options.body).fileSize,max);return Response.json({id,partSize:part,partCount:20});}
 if(url.endsWith('/part'))return Response.json({url:'https://r2.example/part/'+JSON.parse(options.body).partNumber});
 if(url.startsWith('https://r2.example/part/')){const number=Number(url.split('/').at(-1));assert.equal(options.body.size,part);puts.push(number);if(number===12&&failOnce){failOnce=false;throw Error('temporary disconnect');}return new Response('',{headers:{ETag:'a'.repeat(32)}});}
 if(url.endsWith('/complete')){complete=JSON.parse(options.body);return Response.json({video:{id,fileSize:max}});}
 throw Error('Unexpected request '+url);
};
const progress=[];const result=await uploadR2Video(file,{title:'Boundary'},(n,total)=>{assert.equal(total,20);progress.push(n);});
assert.equal(result.fileSize,max);assert.equal(start,1);assert.equal(puts.length,21);assert.equal(puts.filter(n=>n===12).length,2);assert.deepEqual(progress,Array.from({length:20},(_,i)=>i+1));assert.equal(complete.parts.length,20);assert.equal(stored.size,0);
// Persisted progress must resume at the final part without restarting or resending previous parts.
stored.set('prime_r2_upload_v1:123:boundary.mp4:'+max+':1',JSON.stringify({id,partSize:part,partCount:20,parts:Object.fromEntries(Array.from({length:19},(_,i)=>[i+1,'a'.repeat(32)])),startedAt:Date.now()}));
puts=[];await uploadR2Video(file,{title:'Resume'});assert.deepEqual(puts,[20]);assert.equal(start,1);
await assert.rejects(()=>uploadR2Video({...file,size:max+1},{title:'Oversized'}),/200 MiB/);assert.equal(start,1);
console.log('PASS: exact 200 MiB upload, 20 bounded parts, transient retry, resume and oversized rejection.');
const offlineBundle=await build({input:'lib/media-library.ts',platform:'node',write:false,tsconfig:false,resolve:{alias:{'@':resolve('.')}}});
const {saveOfflineMedia}=await import('data:text/javascript;base64,'+Buffer.from(offlineBundle.output[0].code).toString('base64'));
let bytesRead=0,deletes=0;
globalThis.caches={open:async()=>({put:async(key,response)=>{const reader=response.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;if(key.endsWith('/video'))bytesRead+=value.byteLength;}},delete:async()=>{deletes++;}})};window.caches=caches;
Object.defineProperty(globalThis,'navigator',{value:{storage:{estimate:async()=>({quota:max*3,usage:0})}},configurable:true});
const block=new Uint8Array(1024*1024);
function streamResponse(size){let sent=0;return new Response(new ReadableStream({pull(controller){if(sent===size){controller.close();return;}const length=Math.min(block.length,size-sent);controller.enqueue(block.subarray(0,length));sent+=length;}}),{headers:{'Content-Type':'video/mp4'}});}
globalThis.fetch=async()=>streamResponse(max);
await saveOfflineMedia('123',{id:'boundary',storageType:'r2',fileSize:max},'https://r2.example/video','');assert.equal(bytesRead,max);assert.equal(deletes,0);
globalThis.fetch=async()=>streamResponse(max+1);
await assert.rejects(()=>saveOfflineMedia('123',{id:'oversized',storageType:'r2',fileSize:max+1},'https://r2.example/video',''),/offline storage limit/);assert.equal(deletes,1);
console.log('PASS: streaming offline save accepts 200 MiB and removes copies exceeding the boundary.');
