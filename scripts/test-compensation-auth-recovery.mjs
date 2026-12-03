import assert from 'node:assert/strict';
import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
import {build} from 'rolldown';import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url),dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.test/'});
for(const key of ['window','document','navigator','HTMLElement','HTMLInputElement','Event','MouseEvent','CustomEvent','localStorage'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;globalThis.__attempts=[];globalThis.__signedIn=false;globalThis.__applied=0;
const result=await build({input:'app/components/admin/native-runtime-gate.tsx',write:false,platform:'node',tsconfig:false,resolve:{alias:{'@':process.cwd()}},transform:{jsx:{runtime:'automatic'}},onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},plugins:[{
 name:'credit-reauth-fixture',resolveId(id){if(id==='react'||id.startsWith('react/'))return{id:pathToFileURL(require.resolve(id)).href,external:true};if(id==='@capacitor/core')return '\0capacitor';if(id.endsWith('/lib/native-runtime'))return '\0runtime';if(id.endsWith('/lib/secure-admin-auth'))return '\0auth';},
 load(id){if(id==='\0capacitor')return 'export const Capacitor={isNativePlatform:()=>true};';if(id==='\0runtime')return 'export async function nativeRuntimeRequest(){return {runtimeReady:true}} export async function openNativeRuntimeConnection(){}';if(id==='\0auth')return 'export async function startNativeAdminLogin(){globalThis.__signedIn=true;}';}
}],output:{format:'esm'}});
const Gate=(await import('data:text/javascript;base64,'+Buffer.from(result.output[0].code).toString('base64'))).default;
const formBundle=await build({input:'app/components/admin/customer-compensation.tsx',write:false,platform:'node',tsconfig:false,resolve:{alias:{'@':process.cwd()}},transform:{jsx:{runtime:'automatic'}},onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},plugins:[{
 name:'credit-request-fixture',resolveId(id){if(id==='react'||id.startsWith('react/'))return{id:pathToFileURL(require.resolve(id)).href,external:true};if(id.endsWith('/lib/telegram-serverless-client'))return '\0client';},
 load(id){if(id==='\0client')return `export async function callServerless(name,input){globalThis.__attempts.push(input);if(!globalThis.__signedIn){window.dispatchEvent(new CustomEvent('prime-native-auth-required'));throw Object.assign(new Error('Admin authentication required'),{code:'NATIVE_AUTH_REQUIRED'});}return {amount:input.amount,balance:100,transactionId:'fixture-tx',description:input.reason};}`;}
}],output:{format:'esm'}});
const Form=(await import('data:text/javascript;base64,'+Buffer.from(formBundle.output[0].code).toString('base64'))).default;
const {act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root')),onReady=()=>{};
await act(async()=>root.render(createElement(Gate,{onReady},createElement(Form,{customerId:'fixture-customer',onApplied:()=>globalThis.__applied++}))));
let amount=document.querySelector('input'),reason=document.querySelector('textarea');
await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(amount,'100');amount.dispatchEvent(new Event('input',{bubbles:true}));Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(reason,'Delivery delay compensation');reason.dispatchEvent(new Event('input',{bubbles:true}));});
const submit=()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
await act(async()=>submit());assert.equal(globalThis.__attempts.length,1);assert.equal(globalThis.__applied,0);assert.match(document.querySelector('[role="dialog"]').textContent,/Admin sign-in required/);
assert.equal(amount.value,'100');assert.equal(reason.value,'Delivery delay compensation');
await act(async()=>root.render(createElement(Gate,{onReady},createElement(Form,{key:'after-app-update',customerId:'fixture-customer',onApplied:()=>globalThis.__applied++}))));
amount=document.querySelector('input');reason=document.querySelector('textarea');assert.equal(amount.value,'100','Pending amount is restored after remount/update');assert.equal(reason.value,'Delivery delay compensation','Pending reason is restored after remount/update');
await act(async()=>[...document.querySelectorAll('button')].find(node=>node.textContent==='Sign in as Admin').click());
assert.equal(document.querySelector('[role="dialog"]'),null);assert.equal(globalThis.__attempts.length,1,'Signing in must not replay a credit write');assert.equal(document.querySelector('input'),amount);assert.equal(amount.value,'100');assert.equal(reason.value,'Delivery delay compensation');
await act(async()=>submit());assert.equal(globalThis.__attempts.length,2);assert.equal(globalThis.__attempts[0].operationId,globalThis.__attempts[1].operationId,'Explicit retry must retain the original compensation operation ID');assert.equal(globalThis.__applied,1);assert.match(document.body.textContent,/₱100.00 added/);
await act(async()=>root.unmount());dom.window.close();console.log('PASS: actual credit form recovers rejected Admin login in place, retains amount/reason/operation ID, never auto-replays and confirms one explicit retry.');
