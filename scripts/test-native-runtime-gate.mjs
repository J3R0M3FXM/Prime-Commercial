import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'rolldown';
import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url);
const dom=new JSDOM('<div id="root"></div>',{url:'https://local.example/'});
for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent','CustomEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.__runtimeReady=false;globalThis.__native=true;globalThis.__runtimeOpens=0;
const output=await build({input:'app/components/admin/native-runtime-gate.tsx',write:false,platform:'node',tsconfig:false,resolve:{alias:{'@':process.cwd()}},transform:{jsx:{runtime:'automatic'}},plugins:[{
 name:'runtime-gate-fixture',resolveId(id){if(id==='react'||id.startsWith('react/'))return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id==='@capacitor/core')return '\0capacitor';if(id.endsWith('/lib/native-runtime'))return '\0runtime';},
 load(id){if(id==='\0capacitor')return 'export const Capacitor={isNativePlatform:()=>globalThis.__native};';if(id==='\0runtime')return 'export async function nativeRuntimeRequest(){return {runtimeReady:globalThis.__runtimeReady};} export async function openNativeRuntimeConnection(){globalThis.__runtimeOpens++;}';}
}],output:{format:'esm'}});
const Component=(await import('data:text/javascript;base64,'+Buffer.from(output.output[0].code).toString('base64'))).default;
const {act,createElement,useState}=await import('react');const {createRoot}=await import('react-dom/client');
let mounts=0;function Draft(){const [value,setValue]=useState(()=>{mounts++;return 'Customer draft';});return createElement('input',{value,onChange:e=>setValue(e.target.value),'aria-label':'Draft'});}
const root=createRoot(document.getElementById('root'));const readiness=[];const onReady=value=>readiness.push(value);
await act(async()=>root.render(createElement(Component,{onReady},createElement(Draft))));
assert.equal(mounts,0,'Modules must not launch requests before Telegram connection is ready');
assert.match(document.querySelector('[role="dialog"]').textContent,/Connect Admin through Telegram/);
const connect=[...document.querySelectorAll('button')].find(button=>button.textContent==='Connect through Telegram');
await act(async()=>connect.click());assert.equal(globalThis.__runtimeOpens,1);
globalThis.__runtimeReady=true;
await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Check connection').click());
assert.equal(document.querySelector('[role="dialog"]'),null);assert.equal(mounts,1);
const draft=document.querySelector('input');draft.value='Retained draft';
await act(async()=>window.dispatchEvent(new CustomEvent('prime-native-runtime-required')));
assert.ok(document.querySelector('[role="dialog"]'));assert.equal(document.querySelector('input'),draft,'Expired connection must retain mounted modules and drafts');assert.equal(mounts,1);assert.equal(readiness.at(-1),false);
await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Check connection').click());
assert.equal(document.querySelector('[role="dialog"]'),null);assert.equal(mounts,1);assert.equal(readiness.at(-1),true);
await act(async()=>root.unmount());dom.window.close();
console.log('PASS: native connection gate blocks premature module requests, opens Telegram, resumes full Admin, and retains mounted drafts through expiry/reconnection.');
