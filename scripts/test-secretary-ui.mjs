import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'rolldown';

const require = createRequire(import.meta.url);
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="mobile-portrait-viewport" class="admin-viewport"><div id="root"></div></div></body></html>', { url: 'https://local.example/admin' });
for (const key of ['window','document','navigator','localStorage','HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Event','MouseEvent'])
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const calls = [];
let broadcastResult = 'sent', failParentLink=false, failStarter=false;
const stored = new Map();
window.confirm = () => true;
const original = { id:'welcome', name:'Welcome / pRiMe', active:true, triggerType:'message', triggerValue:'hello', matchMode:'contains', responseText:'Hi {{name}}, pRiMe says hello.', mediaUrl:'', priority:100, buttons:[{id:'link',text:'pRiMe Shop',action:'url',url:'https://example.com',response:'',targetFlowId:''}] };
globalThis.__secretaryUI = async (name,input) => {
  calls.push({ name, input });
  if (name === 'sendSecretaryBroadcast') {
    if (input.action === 'list') return { broadcasts: [] };
    return { status: broadcastResult, target: '-100123', messageId: 42 };
  }
  assert.equal(name, 'manageAutomation');
  if (input.action === 'list') return { flows:[original,...stored.values()], settings:{enabled:true,welcomeFlowId:'welcome',businessConnectionId:'connected'}, chats:[{businessConnectionId:'connected',chatId:123,first_name:'Customer'}] };
  if (failParentLink && input.action === 'update' && input.id === 'welcome') throw Error('Link failed');
  if (input.action === 'update' || input.action === 'create') {
    if (failStarter && input.id === 'prime_menu_v1_operations') throw Error('Interrupted setup');
    const saved={...input,id:input.id || 'created'};
    if (saved.id!=='welcome') stored.set(saved.id,saved);
    return saved;
  }
  if (input.action === 'settings') return input;
  return {success:true};
};
const bundled = await build({
  input:resolve('app/components/admin/telegram-secretary-configurator.tsx'), platform:'node', write:false, tsconfig:false,
  transform:{jsx:{runtime:'automatic'}}, resolve:{alias:{'@':process.cwd()}},
  onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},
  plugins:[{name:'secretary-ui-fixtures', resolveId(id){
    if(id==='react'||id.startsWith('react/')||id==='lucide-react')return {id:pathToFileURL(require.resolve(id)).href,external:true};
    if(id.includes('telegram-serverless-client'))return '\0bridge';
    if(id.endsWith('.css'))return '\0css';
  },load(id){if(id==='\0css')return '';if(id==='\0bridge')return 'export const getTelegramServerlessSession=async()=>({authenticated:true,isAdmin:true,tgUserId:"111"});export const callServerless=(name,input)=>globalThis.__secretaryUI(name,input);export const uploadStaffImage=async()=>"tgmedia:fixture123";export const uploadStoryPhoto=async()=>"tgmedia:fixture123";export const resolveTelegramMedia=async v=>v;';}}], output:{format:'esm'}
});
const {default:Secretary} = await import('data:text/javascript;base64,'+Buffer.from(bundled.output[0].code).toString('base64'));
const {createElement,act} = await import('react');
const {createRoot} = await import('react-dom/client');
const style=document.createElement('style');
style.textContent=readFileSync('app/components/admin/secretary-configurator.css','utf8');document.head.append(style);
const root=createRoot(document.getElementById('root'));
await act(async()=>root.render(createElement(Secretary,{serverless:true,onBack(){}})));
const buttons=()=>[...document.querySelectorAll('button')];
const click=async label=>{const button=buttons().find(node=>node.textContent.trim()===label);assert.ok(button,'Missing button '+label);await act(async()=>button.click());};
const byAria=async label=>{const button=document.querySelector('button[aria-label="'+label+'"]');assert.ok(button,'Missing '+label);await act(async()=>button.click());};
assert.equal(document.querySelector('[aria-current=page]').textContent,'Menu');
assert.ok(document.querySelector('[aria-label="Secretary Menu Hierarchy"]'));
assert.ok(!document.body.textContent.includes('Simulator'));
await byAria('Edit Welcome / pRiMe content');
assert.equal(document.querySelector('[aria-selected=true]').textContent,'Reply','Editing opens content first');
const textarea=document.querySelector('.secretary-step-fields textarea');
const message='Keep MY customer casing {{name}}';
await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,message);textarea.dispatchEvent(new Event('input',{bubbles:true}));});
window.confirm=()=>false;await click('Menu');assert.ok(document.querySelector('.secretary-step-content'),'Unsaved reply survives cancelled navigation');window.confirm=()=>true;
await click('Submenus');assert.equal(document.querySelector('.secretary-button-card input').value,'pRiMe Shop');
await click('Save reply');const saved=calls.find(c=>c.input?.action==='update');
assert.equal(saved.input.responseText,message);assert.equal(saved.input.name,original.name);assert.equal(saved.input.buttons[0].text,'pRiMe Shop');
await click('Preview');assert.equal(document.querySelector('[aria-current=page]').textContent,'Preview');
const trigger=document.querySelector('.secretary-display-option .admin-switch-row');await act(async()=>trigger.click());assert.ok(document.querySelector('.secretary-configurator').classList.contains('is-mono'));
for(const width of [360,390,430]){Object.defineProperty(window,'innerWidth',{value:width,configurable:true});assert.equal(window.getComputedStyle(document.querySelector('.secretary-configurator')).maxWidth,'430px');assert.equal(window.getComputedStyle(document.querySelector('h1')).fontWeight,'400');}
await click('Menu');await click('+ Add submenu to Welcome / pRiMe');assert.match(document.body.textContent,/New submenu in/);
assert.match(document.querySelector('.secretary-step-summary small').textContent,/Submenu/);
const reply=document.querySelector('.secretary-step-fields textarea');await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(reply,'Child reply');reply.dispatchEvent(new Event('input',{bubbles:true}));});
failParentLink=true;await click('Save reply');assert.match(document.body.textContent,/Submenu Saved. Could Not Link Parent/);
failParentLink=false;await click('Save reply');assert.equal(calls.filter(call=>call.input.action==='create').length,1,'Retry does not duplicate submenu');
assert.ok(calls.some(call=>call.input.action==='update'&&call.input.id==='welcome'&&call.input.buttons.some(button=>button.targetFlowId==='created')));
assert.ok(stored.get('created').buttons.some(button=>button.text==='Back'&&button.targetFlowId==='welcome'),'Back navigation is automatic');
await click('Menu');
const browser=document.querySelector('[aria-label="Browse another saved menu"]');await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(browser,'welcome');browser.dispatchEvent(new Event('change',{bubbles:true}));});
failStarter=true;await click('Set up PRIME menu');assert.match(document.body.textContent,/resume/);
const partialIds=[...stored.keys()];assert.ok(partialIds.includes('prime_menu_v1_premiums'));
// Simulate an administrator completing one reply before resuming setup.
stored.get('prime_menu_v1_premiums').responseText='Preserve my prices';
failStarter=false;await click('Set up PRIME menu');assert.equal(stored.get('prime_menu_v1_premiums').responseText,'Preserve my prices');
assert.equal(calls.filter(call=>call.input.action==='create'&&call.input.id==='prime_menu_v1_premiums').length,1);
assert.equal([...stored.keys()].filter(id=>id.startsWith('prime_menu_v1_')).length,27);
for (const [key,labels] of Object.entries({main:['INQUIRY','CONNECT WITH US','ORDERING'],inquiry:['Price List','Operations','Other Services'],prices:['Premiums','Essentials','Boosters','Enhancers'],operations:['Warehouses','Operating Hours','Service Area','Couriers','Accepted Payments'],services:['App Development','Security Integration','Payment Integration','Other API Integrations'],connect:['Follow us on X','Join our Group'],ordering:['Place an Order','Check Order Status','Cancel Order'],place:['Manual','Prime Core App']})) {
  assert.deepEqual(stored.get('prime_menu_v1_'+key).buttons.filter(button=>!['back','home'].includes(button.id)).map(button=>button.text),labels,'Requested structure: '+key);
}

assert.equal(calls.filter(call=>call.input.action==='settings').length,0,'Setup never changes the live welcome menu or enables auto replies');
assert.equal(document.querySelectorAll('.secretary-outline-item').length,4,'Main menu has three sections');
await byAria('Expand INQUIRY');await byAria('Expand Price List');
assert.match(document.querySelector('[aria-label="Edit Premiums"]').textContent,/Sub-submenu/);
await byAria('Edit Premiums content');assert.equal(document.querySelector('.secretary-step-fields textarea').value,'Preserve my prices');
await click('Settings');const mainSelect=document.querySelector('.secretary-main-menu select');await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(mainSelect,'prime_menu_v1_main');mainSelect.dispatchEvent(new Event('change',{bubbles:true}));});
await click('Save Settings');assert.match(document.body.textContent,/Finish these replies/);assert.equal(calls.filter(call=>call.input.action==='settings').length,0,'Incomplete replies cannot be published');
await act(async()=>root.unmount());
console.log('PASS: Main Menu/Submenu/Sub-submenu outline, reply-first editor, mobile typography, draft guard, retry-safe setup and incomplete-menu guard.');

const treeBundle=await build({input:resolve('app/components/admin/secretary-menu-tree.tsx'),platform:'node',write:false,tsconfig:false,transform:{jsx:{runtime:'automatic'}},resolve:{alias:{'@':process.cwd()}},onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},plugins:[{name:'react',resolveId(id){if(id==='react'||id.startsWith('react/'))return {id:pathToFileURL(require.resolve(id)).href,external:true};}}],output:{format:'esm'}});
const Tree=(await import('data:text/javascript;base64,'+Buffer.from(treeBundle.output[0].code).toString('base64'))).default;
const menus=Array.from({length:81},(_,i)=>({id:'menu'+i,name:'Menu '+i,active:true,responseText:'Reply',buttons:i<80?[{id:'next',text:'Next Level',action:'flow',targetFlowId:'menu'+(i+1)}]:[{id:'home',text:'Return Home',action:'flow',targetFlowId:'menu0'}]}));
const treeRoot=createRoot(document.getElementById('root'));await act(async()=>treeRoot.render(createElement(Tree,{flows:menus,mainMenuId:'menu0',onEdit(){},onAdd(){}})));
for(let depth=1;depth<80;depth++)await byAria('Expand Next Level');
assert.equal(document.querySelectorAll('.secretary-outline-item').length,81,'All levels are navigable without recursive cycles');
assert.ok(!document.body.textContent.includes('Return Home'),'Return links never duplicate the hierarchy');
assert.ok([...document.querySelectorAll('.secretary-outline-item')].every(node=>Number(node.style.getPropertyValue('--menu-depth'))<=3),'Deep menus never widen the phone layout');
await act(async()=>treeRoot.unmount());console.log('PASS: 81 levels and cyclic navigation remain bounded and portrait.');
