import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';
import {build} from 'rolldown';
import postcss from 'postcss';
const require=createRequire(import.meta.url);
process.on('uncaughtException',error=>{console.error(String(error.stack||error).replace(/data:text\/javascript;base64,[^\s)]+/g,'[bundled UI fixture]'));process.exit(1);});
const dom=new JSDOM('<div id="mobile-portrait-viewport" class="admin-viewport"><div id="root"></div></div>',{url:'https://example.test/admin'});
for(const key of ['window','document','navigator','HTMLElement','HTMLInputElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.requestAnimationFrame=callback=>setTimeout(callback,0);
globalThis.cancelAnimationFrame=clearTimeout;
const calls=[];
let rejectSession=false;
let storeOpen=true;let storeSaveFails=false;
let missingConfiguration=false;let configurationUnavailable=false;
globalThis.fetch=async url=>({ok:true,json:async()=>String(url).includes('prime-admin-gateway')?{ok:true,database:true,schedulerLastRunAt:Date.now()}:{ok:true,kv:true}});
Object.defineProperty(document,'hidden',{value:false,configurable:true});
Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});
globalThis.__workspaceRpc=async(name,input={})=>{
 calls.push({name,input});
 if(name==='manageDeviceSecurity')return {available:true,authenticated:!rejectSession,isAdmin:!rejectSession};
 if(name==='manageSmsEvidence'||name==='manageVideos')return {configured:true};
 if(name==='getTelegramSession')return {authenticated:!rejectSession,isAdmin:!rejectSession};
 if(name==='getPublicOrderQueue')return {pending:0,processing:0,completed:0};
 if(name==='manageNotifications')return {notifications:[
  {id:'a',status:'failed',lastError:'superseded_status_or_template',messageText:'private body',createdAt:1000},
  {id:'b',status:'failed',lastError:'recipient_unavailable',createdAt:2000},
  {id:'c',status:'sent',sentAt:7000,createdAt:3000}
 ]};
 if(name==='manageOrders')return {orders:[]};
 if(name==='health'&&input.action==='getStoreStatus')return {acceptingOrders:storeOpen};
 if(name==='health'&&input.action==='setStoreStatus'){if(storeSaveFails)throw Error('Status save failed');storeOpen=input.acceptingOrders;return {acceptingOrders:storeOpen};}
 if(name==='manageOcrSettings')return {provider:'ocr_space',ocrSpaceConfigured:true,googleVisionConfigured:false};
 if(name==='manageIplocateSettings'||name==='manageTomtomSettings'){if(name==='manageTomtomSettings'&&configurationUnavailable)throw Error('Provider settings unavailable');return {configured:!missingConfiguration};}
 if(name==='manageCouriers')return [{id:'courier-1',name:'Existing Courier',type:'own_delivery',baseFare:50,isActive:true,pricingBands:[{fromKm:0,toKm:null,ratePerKm:10}]}];
 if(['getCatalog','getPublicCouriers','getPublicPaymentMethods','getPublicCharges','getActivePromos','manageProducts','manageWarehouses'].includes(name))return [];
 throw Error('Unexpected request '+name);
};
async function bundle(entry,stubPanels=false){
 const output=await build({input:resolve(entry),platform:'node',write:false,tsconfig:false,transform:{jsx:{runtime:'automatic'}},resolve:{alias:{'@':process.cwd()}},onLog(level,log,handler){if(!['MODULE_LEVEL_DIRECTIVE','INEFFECTIVE_DYNAMIC_IMPORT'].includes(log.code))handler(level,log);},plugins:[{
 name:'workspace-fixtures',
 resolveId(id,importer){
  if(stubPanels&&importer?.endsWith('/app/admin/page.tsx')&&((id.includes('/admin/')&&!id.endsWith('native-runtime-gate')&&!id.endsWith('store-status-control'))||id.endsWith('support-tickets')))return '\0panel:'+id;
  if(id.includes('r2-media-client'))return '\0r2';
  if(id.includes('telegram-serverless-client'))return '\0bridge';
  if(id.endsWith('warehouse-map'))return '\0map';
  if(stubPanels&&(id.includes('prime-identity-header')||id.includes('prime-order-queue')))return '\0header';
  if(id==='react'||id.startsWith('react/')||id==='lucide-react'||id==='motion/react')return {id:pathToFileURL(require.resolve(id)).href,external:true};
  if(id.endsWith('?inline'))return '\0inline:'+resolve(id.replace(/^@\//,''));
  if(id.endsWith('.css'))return '\0css';
 },
 load(id){
  if(id.startsWith('\0panel:'))return `import React from 'react';export default function Panel({onBack}){return <main className="serverless-admin-panel"><h1>${id.slice(7).split('/').at(-1)}</h1><button onClick={onBack}>Back to Admin</button></main>}`;
  if(id==='\0header')return 'export default function Header(){return null}';
  if(id==='\0r2')return 'export const checkR2Connection=async()=>({connected:true,multipart:true})';
  if(id==='\0bridge')return 'export const callServerless=(name,input)=>globalThis.__workspaceRpc(name,input);export const getTelegramServerlessSession=()=>globalThis.__workspaceRpc("getTelegramSession");export const resolveTelegramMedia=async value=>value;export const uploadStaffImage=async()=>{throw Error("Unexpected upload")};';
  if(id==='\0css')return '';
  if(id==='\0map')return 'export default function Map(){return null}';
  if(id.startsWith('\0inline:'))return 'export default '+JSON.stringify('data:image/svg+xml;base64,'+readFileSync(id.slice(8).replace(/\?inline$/,'')).toString('base64'));
 },
 transform(code,id){if(id.startsWith('\0panel:'))return {code:require('typescript').transpileModule(code,{compilerOptions:{jsx:require('typescript').JsxEmit.ReactJSX,module:require('typescript').ModuleKind.ESNext}}).outputText};}
 }],output:{format:'esm'}});
 return (await import('data:text/javascript;base64,'+Buffer.from(output.output[0].code).toString('base64'))).default;
}
const {act,createElement}=await import('react');const {createRoot}=await import('react-dom/client');
const root=createRoot(document.getElementById('root'));
const queueIntervals=[];const baseInterval=window.setInterval;window.setInterval=(callback,delay,...args)=>{queueIntervals.push(delay);return baseInterval.call(window,callback,delay,...args);};
const Admin=await bundle('app/admin/page.tsx',true);
await act(async()=>root.render(createElement(Admin)));
const dashboardStyle=document.createElement('style');dashboardStyle.textContent=readFileSync('app/admin/admin-portrait.css','utf8');document.head.append(dashboardStyle);
const dashboard=document.querySelector('.admin-reference-home');assert.ok(dashboard);
assert.equal(window.getComputedStyle(dashboard.querySelector('.prime-admin-tool-list')).gridTemplateColumns.replace(/\s|px/g,''),'repeat(2,minmax(0,1fr))');
assert.equal(window.getComputedStyle(dashboard.querySelector('.prime-admin-tool-list button')).minHeight,'44px');
assert.equal(window.getComputedStyle(dashboard.querySelector('.prime-admin-tool-list button')).borderRadius,'9px');
assert.equal(dashboard.querySelectorAll('.prime-admin-kpis .prime-admin-kpi-icon svg').length,3);
assert.equal(dashboard.querySelectorAll('.prime-admin-tool-group').length,4);
assert.ok(dashboard.querySelector('.admin-module-launcher__heading [aria-label="Store status"]'));
const storeSwitch=()=>document.querySelector('[role="switch"][aria-label="Accept customer orders"]');
assert.equal(storeSwitch().getAttribute('aria-checked'),'true');
await act(async()=>storeSwitch().click());
assert.equal(storeSwitch().getAttribute('aria-checked'),'false');
assert.match(document.body.textContent,/STORE IS CLOSED \| NOT ACCEPTING ORDERS/);
storeSaveFails=true;
await act(async()=>storeSwitch().click());
assert.equal(storeSwitch().getAttribute('aria-checked'),'false','Failed update does not pretend store reopened');
assert.match(document.body.textContent,/Status save failed/);
storeSaveFails=false;
await act(async()=>storeSwitch().click());
assert.equal(storeSwitch().getAttribute('aria-checked'),'true');
const tiles=()=>[...document.querySelectorAll('.prime-admin-tool-list button')];
assert.equal(tiles().length,17,'Every module must remain available');
const names=tiles().map(button=>button.querySelector('strong').textContent);
for(const name of names){
 const beforeNavigation=calls.length;
 await act(async()=>tiles().find(button=>button.querySelector('strong').textContent===name).click());
 assert.ok(document.querySelector('.prime-admin-app > .serverless-admin-panel'),`${name} uses the shared portrait shell`);
 const queueRead=calls.slice(beforeNavigation).find(call=>call.name==='getPublicOrderQueue');assert.ok(queueRead,'Queue is refreshed on module entry');
 assert.equal(queueIntervals.at(-1),name==='System'?15000:30000,'System queue refreshes every 15 seconds; other module cadence is retained');
 assert.equal(typeof queueRead.input.diagnosticCycle,name==='System'?'number':'undefined','System queue bypasses the normal read cache');
 await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Back to Admin').click());
 assert.equal(tiles().length,17);
}
const search=document.querySelector('input[aria-label="Find Admin module"]');
async function type(value){await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(search,value);search.dispatchEvent(new Event('input',{bubbles:true}));});}
const reads=calls.length;
await type('sms');assert.equal(tiles().length,1);assert.match(tiles()[0].textContent,/Payments/);
await type('FaQ');assert.equal(tiles().length,1);assert.match(tiles()[0].textContent,/Support/);
await type('not-a-real-module');assert.equal(tiles().length,0);assert.match(document.body.textContent,/No matching workspace/);
assert.equal(calls.length,reads,'Module search must not issue backend requests');
await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Clear search').click());assert.equal(tiles().length,17);
await act(async()=>root.unmount());
window.setInterval=baseInterval;
dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new dom.window.Event('close'));};
let monitorTick;let monitorDelay;let clearedMonitor=false;
const originalInterval=window.setInterval;const originalClearInterval=window.clearInterval;
window.setInterval=(callback,delay)=>{monitorTick=callback;monitorDelay=delay;return 987;};
window.clearInterval=id=>{if(id===987)clearedMonitor=true;else originalClearInterval(id);};
const monitorStyles=document.createElement('style');monitorStyles.textContent=readFileSync('app/admin/admin-portrait.css','utf8');document.head.append(monitorStyles);
const systemRoot=createRoot(document.getElementById('root'));const System=await bundle('app/components/admin/telegram-serverless-system-panel.tsx');
await act(async()=>systemRoot.render(createElement(System,{onBack(){}})));
assert.ok(document.querySelector('main.serverless-admin-panel.serverless-system-panel'),'System must participate in the bounded scrolling shell');
await act(async()=>[...document.querySelectorAll('[role=tab]')].find(button=>button.textContent==='Alerts').click());
assert.match(document.body.textContent,/Sent in 4s/);
assert.match(document.body.textContent,/Telegram could not reach/);
assert.match(document.body.textContent,/Skipped because/);
assert.doesNotMatch(document.body.textContent,/private body/);
assert.ok(calls.some(c=>c.name==='manageNotifications'&&c.input.action==='list'));
const filter=document.querySelector('[aria-label="Filter notifications"]');
await act(async()=>{filter.value='Failed';filter.dispatchEvent(new Event('change',{bubbles:true}));});
assert.doesNotMatch(document.body.textContent,/Skipped because/);
assert.match(document.body.textContent,/Telegram could not reach/);
await act(async()=>[...document.querySelectorAll('[role=tab]')].find(button=>button.textContent==='API').click());
assert.match(document.body.textContent,/TomTom/);assert.match(document.body.textContent,/IPLocate/);
await act(async()=>[...document.querySelectorAll('[role=tab]')].find(button=>button.textContent==='Diagnostics').click());
const runDiagnostics=()=>document.querySelector('[aria-label="Run read-only system checks"]');
assert.ok(runDiagnostics());await act(async()=>runDiagnostics().click());
assert.equal(monitorDelay,15000,'Monitors refresh every 15 seconds');
assert.equal(document.querySelectorAll('[aria-label^="View " ][aria-label$=" diagnostics"]').length,19,'All active services have wired cards');
assert.equal(document.querySelector('[aria-label="View Device Fingerprinting diagnostics"]'),null,'Device fingerprinting is not shown as a standalone monitor');
assert.equal(document.querySelector('[aria-label="View Scheduler diagnostics"]'),null,'Built-in scheduler is not shown as a duplicate monitor');
await act(async()=>document.querySelector('[aria-label="View Admin Auth diagnostics"]').click());
assert.ok(document.querySelector('dialog[open]'),'Service opens a diagnostics dialog');
assert.match(document.querySelector('dialog').textContent,/Verified Admin session responded/);
assert.match(document.querySelector('dialog').textContent,/Response time/);
await act(async()=>document.querySelector('dialog button').click());
assert.equal(document.querySelector('dialog').hasAttribute('open'),false,'Close dismisses diagnostics');
const beforeTick=calls.length;
Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});
await act(async()=>monitorTick());
assert.ok(calls.length>beforeTick,'Timer refreshes real probes');
Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
const hiddenCalls=calls.length;await act(async()=>monitorTick());
assert.equal(calls.length,hiddenCalls,'Hidden screens pause polling');
Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});
assert.equal(calls.some(call=>(call.name==='health'&&!['getStoreStatus','setStoreStatus'].includes(call.input.action))||call.name==='manageGeoapifySettings'),false,'Native diagnostics must use supported current-provider endpoints');
assert.ok(calls.some(call=>call.name==='getCatalog'&&call.input.resolveMedia===false),'Diagnostics must avoid eager media resolution');
const healthyLights=[...document.querySelectorAll('.prime-monitor-light--healthy')];
assert.equal(window.getComputedStyle(healthyLights[0]).backgroundColor,'rgb(22, 101, 52)','Healthy lights use visible dark green');
assert.equal(window.getComputedStyle(healthyLights[0]).width,'8px');
for(const icon of document.querySelectorAll('.prime-monitor-icon')){assert.equal(icon.getAttribute('stroke-width'),'2.6');assert.ok(icon.classList.contains('text-blue-600'));assert.equal(window.getComputedStyle(icon).color,'rgb(21, 87, 176)');}
assert.equal(healthyLights.length,19,'Every healthy service has a green light');
assert.equal(new Set(healthyLights.map(light=>light.style.animationDelay)).size,19,'Service lights have independent phases');
assert.ok(new Set(healthyLights.map(light=>light.style.animationDuration)).size>1,'Lights do not all pulse at one rate');
missingConfiguration=true;await act(async()=>runDiagnostics().click());
const geocoding=()=>document.querySelector('[aria-label="View Geocoding diagnostics"]');
assert.match(geocoding().textContent,/Degraded/,'Missing setup is degraded rather than healthy');
assert.ok(geocoding().querySelector('.prime-monitor-light--degraded'),'Degraded service uses orange flicker');
assert.match(document.querySelector('.prime-monitor-summary').textContent,/degraded/);
await act(async()=>geocoding().click());assert.match(document.querySelector('dialog').textContent,/Degraded/);assert.ok(document.querySelector('dialog .text-orange-700'),'Detailed status stays orange');await act(async()=>document.querySelector('dialog button').click());
configurationUnavailable=true;await act(async()=>runDiagnostics().click());assert.match(geocoding().textContent,/Failed/,'An unavailable configuration endpoint is a real failure');assert.equal(geocoding().querySelector('.prime-monitor-light--degraded'),null,'Failed service cannot retain the orange flicker');assert.equal(geocoding().querySelector('.prime-monitor-light--healthy'),null,'Failed service cannot show a green pulse');
configurationUnavailable=false;missingConfiguration=false;
rejectSession=true;await act(async()=>runDiagnostics().click());
await act(async()=>document.querySelector('[aria-label="View Admin Auth diagnostics"]').click());
assert.match(document.querySelector('dialog').textContent,/Failed/,'A denied session must show a diagnostic failure');
assert.match(document.querySelector('dialog').textContent,/Diagnostic condition not met/,'Failure details explain the unmet check');
await act(async()=>systemRoot.unmount());
assert.ok(clearedMonitor,'Polling is cleaned up on exit');
window.setInterval=originalInterval;window.clearInterval=originalClearInterval;
const logisticsRoot=createRoot(document.getElementById('root'));const Logistics=await bundle('app/components/admin/telegram-serverless-logistics-panel.tsx');rejectSession=false;
await act(async()=>logisticsRoot.render(createElement(Logistics,{onBack(){},initialSection:'courier'})));
await act(async()=>document.querySelector('[aria-label="Edit Existing Courier"]').click());
assert.ok(document.querySelector('.courier-rate-band input[readonly]'),'Existing distance bands remain editable in the compact form');
assert.match(document.querySelector('[role=dialog]').textContent,/Save Courier/);
await act(async()=>logisticsRoot.unmount());
const css=readFileSync('app/admin/admin-portrait.css','utf8');const rules=postcss.parse(css);
for(const rule of rules.nodes.filter(node=>node.type==='rule'&&node.selector.includes('.pos-categories')&&!node.selector.includes('button'))){assert.equal(rule.nodes.find(node=>node.prop==='overflow-x')?.value,'hidden','POS categories may not create a horizontal scroller');}
assert.match(css,/\.courier-rate-band\s*\{[^}]*grid-template-columns:\s*repeat\(2,minmax\(0,1fr\)\)/);
console.log('PASS: all 17 dashboard routes and back navigation, local module/submodule search, System API/diagnostics success and failure, current native endpoints, existing courier editor and vertical layout contracts.');
