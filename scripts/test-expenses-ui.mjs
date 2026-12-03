import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';
import {build} from 'rolldown';
const require=createRequire(import.meta.url);
process.on('uncaughtException',error=>{console.error(String(error.stack||error).replace(/data:text\/javascript;base64,[^\s)]+/g,'[UI fixture]'));process.exit(1);});
const dom=new JSDOM('<div id="mobile-portrait-viewport"><div id="root"></div></div>',{url:'https://example.test/admin'});
for(const key of ['window','document','navigator','HTMLElement','HTMLInputElement','HTMLTextAreaElement','Event','MouseEvent','KeyboardEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let authorized=true,failSave=false;const calls=[],savedFiles=[];
let rows=[{id:'fixture-1',type:'expense',amount_cents:12999,category:'Supplies',entry_date:'2026-12-03',entry_time:'09:00',payee:'Shop',method:'cash',reference:'00123',notes:'Receipt on file',receipt_id:'private-fixture-01',status:'active',void_reason:'',version:1,created_by:'333',updated_by:'333',created_at:Date.now(),updated_at:Date.now(),history:[{action:'create',by:'333',at:Date.now(),version:1,values:{amount_cents:12999,category:'Supplies'}}]}];
globalThis.__session=async()=>({authenticated:authorized,isAdmin:authorized});
globalThis.__csvSaved=async(blob,name)=>savedFiles.push({text:await blob.text(),name});
globalThis.__expenseRpc=async(name,input)=>{
 calls.push({name,input});assert.equal(name,'manageCharges');
 const action=input.action.slice(8);
 if(action==='list'||action==='export')return {entries:rows,summary:{count:rows.length,expenses:rows.filter(row=>row.status==='active'&&row.type==='expense').reduce((sum,row)=>sum+row.amount_cents,0),income:0,net:-rows.filter(row=>row.status==='active').reduce((sum,row)=>sum+row.amount_cents,0)},categories:['Supplies','Utilities'],breakdown:[],page:1,pageSize:30,from:input.from,to:input.to};
 if(action==='create'||action==='update'){
  if(failSave)throw new Error('Temporary connection failure.');
  const row={...(rows.find(row=>row.id===input.id)||rows[0]),id:input.id||'created-2',type:input.type,amount_cents:Math.round(Number(input.amount)*100),category:input.category,notes:input.notes,entry_date:input.entryDate,entry_time:input.entryTime,receipt_id:input.receiptId};
  rows=[row,...rows.filter(old=>old.id!==row.id)];return {entry:row};
 }
 if(action==='detail')return {entry:rows.find(row=>row.id===input.id)};
 if(action==='receipt')return {receipt:{name:'receipt.jpg',data:'/9j/2Q=='}};
 if(action==='void'){rows=rows.map(row=>row.id===input.id?{...row,status:'voided',void_reason:input.reason,version:row.version+1}:row);return {entry:rows.find(row=>row.id===input.id)};}
 throw new Error('Unexpected fixture action '+action);
};
const csv=readFileSync('lib/product-spreadsheet.ts','utf8').split('\n').find(line=>line.startsWith('export function productCsv'));
const bundled=await build({input:resolve('app/components/admin/expenses-panel.tsx'),logLevel:'silent',platform:'node',tsconfig:false,transform:{jsx:{runtime:'automatic'}},plugins:[{name:'fixture',resolveId(id){if(['react','react/jsx-runtime','lucide-react'].includes(id))return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id.includes('telegram-serverless-client'))return '\0rpc';if(id.endsWith('product-spreadsheet'))return '\0csv';if(id.endsWith('.css'))return '\0css';if(id.startsWith('@/'))return resolve(id.slice(2)+(id.endsWith('/expenses')?'.ts':''));},load(id){if(id==='\0rpc')return 'export const callServerless=(name,input)=>globalThis.__expenseRpc(name,input);export const getTelegramServerlessSession=()=>globalThis.__session();';if(id==='\0css')return '';if(id==='\0csv')return csv.replace(/:unknown\[\]\[\]/g,'').replace(/:string(?=\{)/g,'')+'\nexport const saveProductSpreadsheet=(blob,name)=>globalThis.__csvSaved(blob,name);';}}],output:{format:'esm',inlineDynamicImports:true}});
const {default:Panel}=await import('data:text/javascript;base64,'+Buffer.from(bundled.output[0].code).toString('base64'));
const {createElement,act}=await import('react'),{createRoot}=await import('react-dom/client');
let root=createRoot(document.getElementById('root'));
const tick=async()=>{await new Promise(resolve=>setTimeout(resolve,0));};
const buttons=()=>[...document.querySelectorAll('button')];
async function click(text){const button=buttons().find(button=>button.textContent===text);assert.ok(button,'Missing '+text);await act(async()=>{button.click();await tick();});}
async function fill(label,value){const scope=document.querySelector('[role=dialog]')||document;const field=[...scope.querySelectorAll('label')].find(el=>el.textContent.trim().startsWith(label))?.querySelector('input,textarea,select')||scope.querySelector('[aria-label="'+label+'"]');assert.ok(field,'Missing field '+label);await act(async()=>{if(field.tagName==='SELECT'){field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));}else{Object.getOwnPropertyDescriptor(field.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}));}await tick();});}
async function submit(){await act(async()=>{document.querySelector('[role=dialog] form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await tick();});}
await act(async()=>{root.render(createElement(Panel,{onBack(){}}));await tick();});
assert.match(document.body.textContent,/₱129.99/);assert.match(document.body.textContent,/Manual entries only/);
await click('Add Entry');await fill('Amount','105.25');await fill('Category','__custom');await fill('New Category','=Private Category');await fill('Notes','Paid in cash');
failSave=true;await submit();assert.match(document.querySelector('[role=dialog]').textContent,/Temporary connection failure/);assert.equal(document.querySelector('[aria-label=Amount]').value,'105.25');
const first=calls.findLast(call=>call.input.action==='expense.create').input;await fill('Notes','Paid in cash, receipt confirmed');failSave=false;await submit();const second=calls.findLast(call=>call.input.action==='expense.create').input;assert.equal(first.operationId,second.operationId,'Edited retry keeps the same save request');assert.equal(second.notes,'Paid in cash, receipt confirmed');assert.equal(document.querySelector('[role=dialog]'),null);
assert.match(document.body.textContent,/₱105.25/);
await click('Export CSV');assert.equal(savedFiles.length,1);assert.match(savedFiles[0].text,/'=Private Category/,'CSV neutralizes formula-like text');assert.match(savedFiles[0].name,/PRIME-Cash-Flow/);
await act(async()=>{document.querySelector('.expenses-entry').open=true;});await click('Edit Entry');await fill('Amount','99.99');await submit();assert.equal(calls.findLast(call=>call.input.action==='expense.update').input.version,1);
await act(async()=>{document.querySelector('.expenses-entry').open=true;});await click('Void Entry');await fill('Reason','Entered twice');await submit();assert.equal(calls.findLast(call=>call.input.action==='expense.void').input.reason,'Entered twice');assert.match(document.body.textContent,/original record and history are retained/);
// The saved fixture receipt opens in a dismissible portrait dialog.
await act(async()=>{document.querySelectorAll('.expenses-entry')[1].open=true;});await click('View Receipt');assert.ok(document.querySelector('[aria-label="Receipt Preview"] img'));await act(async()=>document.querySelector('[aria-label="Close Receipt Preview"]').click());assert.equal(document.querySelector('[aria-label="Receipt Preview"]'),null);
await click('Add Entry');await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(document.querySelector('[role=dialog]'),null);assert.equal(document.body.style.overflow,'');
await act(async()=>root.unmount());authorized=false;const before=calls.length;root=createRoot(document.getElementById('root'));await act(async()=>{root.render(createElement(Panel,{onBack(){}}));await tick();});assert.equal(calls.length,before,'Unauthorized UI never requests ledger or receipt data');assert.ok(buttons().find(button=>button.textContent==='Add Entry').disabled);
await act(async()=>root.unmount());dom.window.close();
const admin=readFileSync('app/admin/page.tsx','utf8');assert.match(admin,/screen\?\.module === "expenses"/);assert.match(admin,/expenses: "expense income cash flow/);
const styles=readFileSync('app/components/admin/expenses.css','utf8');assert.match(styles,/repeat\(3,minmax\(0,1fr\)\)/);assert.match(styles,/max-width:430px/);assert.doesNotMatch(styles,/overflow-x:\s*(auto|scroll)/);assert.doesNotMatch(readFileSync('app/components/admin/expenses-panel.tsx','utf8'),/<table\b/);
console.log('PASS: rendered expense creation/edit/void, retained failed-save draft, stable retry ID, private receipt dismissal, admin gate, CSV formula protection and compact portrait layout.');
