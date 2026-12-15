import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'rolldown';
import {JSDOM} from 'jsdom';

const require=createRequire(import.meta.url);
const dom=new JSDOM('<div id="root"></div>',{url:'https://local.example/'});
for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent','localStorage'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.__quoteAttempts=0;
const output=await build({input:'app/components/admin/telegram-serverless-pos-panel.tsx',write:false,platform:'node',tsconfig:false,resolve:{alias:{'@':process.cwd()}},transform:{jsx:{runtime:'automatic'}},plugins:[{
 name:'bill-retry-fixture',
 resolveId(id){if(id==='react'||id.startsWith('react/')||id==='lucide-react')return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id.endsWith('/lib/telegram-serverless-client'))return '\0client';},
 load(id){if(id==='\0client')return `export async function resolveTelegramMedia(value){return value;}
 export async function getTelegramServerlessSession(){return {authenticated:true,isAdmin:true,tgUserId:'999'};}
 export async function callServerless(name,input){
  if(name==='getCatalog')return [{id:'coffee',name:'Coffee',price:100,stock:5,isActive:true}];
  if(name==='createPosOrder'){
   if(input.action!=='quote')throw new Error('This test must never create a sale');
   if(++globalThis.__quoteAttempts===1)throw new Error('signal timed out');
   return {totalAmount:100,payableNow:100,payableOnDelivery:0,cart:{subtotal:100,items:[]},chargeResult:{totalChargesAmount:0,computedCharges:[]},creditsUsed:0};
  }
  return [];
 }`;}
}],output:{format:'esm'}});
const Component=(await import('data:text/javascript;base64,'+Buffer.from(output.output[0].code).toString('base64'))).default;
const {act,createElement}=await import('react');const {createRoot}=await import('react-dom/client');
const root=createRoot(document.getElementById('root'));
const button=label=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===label||node.textContent.includes(label));
await act(async()=>root.render(createElement(Component,{onBack(){}})));
await act(async()=>button('Coffee').click());
await act(async()=>button('Ticket').click());
const name=document.querySelector('input[placeholder="Name for the order"]');
await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(name,'Fixture Customer');name.dispatchEvent(new Event('input',{bubbles:true}));});
await act(async()=>button('Continue to Payment').click());
await act(async()=>{await new Promise(resolve=>setTimeout(resolve,650));});
assert.match(document.querySelector('[role="alert"]').textContent,/bill request timed out.*transaction is saved/i);
assert.ok(button('Retry Bill'));
assert.equal(document.body.textContent.includes('Updating bill…'),false,'A failed request must not remain in the loading state');
await act(async()=>button('Retry Bill').click());
await act(async()=>{await new Promise(resolve=>setTimeout(resolve,650));});
assert.equal(globalThis.__quoteAttempts,2);
assert.equal(document.querySelector('[role="alert"]'),null);
assert.equal(button('Retry Bill'),undefined);
assert.ok(button('Confirm ₱100.00 received'));
await act(async()=>root.unmount());dom.window.close();
console.log('PASS: timed-out billing exits loading, preserves the transaction, exposes Retry Bill and recovers without creating a sale.');
