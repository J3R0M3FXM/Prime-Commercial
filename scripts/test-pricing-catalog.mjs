import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';import {build} from 'rolldown';import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url),dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/admin'});for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const calls=[];let product={revision:0,id:'p1',name:'Bottle',price:10,stock:7,isActive:true,sortOrder:1,bundleConfig:{customSetting:{keep:true},lowStockThreshold:3,variants:[{id:'v1',name:'10 ml Amyl',price:10,stock:7,imageUrl:'tgmedia:original',formula:'amyl'}]}};
globalThis.__catalog={session:async()=>({authenticated:true,isAdmin:true}),call:async(name,input)=>{calls.push({name,input});if(input.action==='catalog')return [product];if(input.action==='updateVariantPrices'){const variants=product.bundleConfig.variants.map(v=>({...v}));for(const row of input.variantPrices){const existing=variants.find(v=>v.id===row.id);assert.equal(existing.price,row.expectedPrice);existing.price=row.price;}for(const row of input.newVariants)variants.push({...row,stock:0,tag:'NONE',imageUrl:''});product={...product,price:Math.min(...variants.map(v=>v.price)),bundleConfig:{...product.bundleConfig,variants}};return {success:true};}if(input.action==='saveCatalog'){product={...product,...input.values};return {success:true,product};}throw Error('Unexpected catalog write');}};
const output=await build({input:'app/components/admin/telegram-serverless-catalog-panel.tsx',write:false,platform:'node',tsconfig:false,resolve:{alias:{'@':process.cwd()}},transform:{jsx:{runtime:'automatic'}},onLog(level,log,handler){if(log.code!=='MODULE_LEVEL_DIRECTIVE')handler(level,log);},plugins:[{name:'catalog',resolveId(id){if(id==='react'||id.startsWith('react/')||id==='lucide-react')return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id.includes('telegram-serverless-client'))return '\0rpc';if(id.includes('asset-library-panel')||id.includes('telegram-media-image')||id.includes('product-spreadsheet-panel'))return '\0empty';},load(id){if(id==='\0rpc')return 'export const callServerless=(n,i)=>globalThis.__catalog.call(n,i);export const getTelegramServerlessSession=()=>globalThis.__catalog.session();export const uploadProductImage=()=>{throw Error("Unexpected upload")};';if(id==='\0empty')return 'export default function Empty(){return null};export const AssetPickerButton=Empty;';}}],output:{format:'esm'}});
const Panel=(await import('data:text/javascript;base64,'+Buffer.from(output.output[0].code).toString('base64'))).default;const {createElement,act}=await import('react'),{createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));
await act(async()=>root.render(createElement(Panel,{onBack(){}})));await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
await act(async()=>document.querySelector('[aria-label="Edit Bottle"]').click());const field=label=>document.querySelector(`[aria-label="${label}"]`),button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
async function change(label,value){await act(async()=>{const node=field(label),proto=node.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(node,value);node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));});}
assert.equal(field('0.10 reference price').form,null,'Preview anchors are detached from the product save form');
assert.equal(field('0.10 reference price').closest('[hidden]')!==null,true);
await act(async()=>button('Options (1)').click());
assert.equal(field('0.10 reference price').closest('[hidden]'),null);
await change('0.10 reference price','100');await change('1.00 reference price','500');await change('Pricing unit','ml');await act(async()=>button('Generate Preview').click());await change('Option for 0.20 ml','variant:0');await change('Option for 0.30 ml','new');await act(async()=>field('Confirm new options').click());await act(async()=>button('Apply and Save Prices').click());assert.equal(calls.filter(c=>c.input.action==='saveCatalog').length,0,'Matrix saves must not overwrite the general product draft');assert.equal(calls.filter(c=>c.input.action==='updateVariantPrices').length,1,'Apply saves selected prices immediately');assert.equal(product.bundleConfig.variants[0].price,calls.find(c=>c.input.action==='updateVariantPrices').input.variantPrices[0].price);assert.match(document.body.textContent,/Prices saved and verified/);assert.deepEqual(product.bundleConfig.customSetting,{keep:true});assert.equal(product.stock,7);assert.equal(product.bundleConfig.variants[0].imageUrl,'tgmedia:original');
await act(async()=>button('Bundles').click());
const offerField=text=>[...document.querySelectorAll('label')].find(n=>n.textContent.startsWith(text)).querySelector('input');
assert.equal(offerField('Buy More, Save More').closest('[hidden]'),null);
await act(async()=>offerField('Buy More, Save More').click());
assert.equal(offerField('Minimum Quantity').value,'2');
await act(async()=>{
 const input=offerField('Discount (%)');
 Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'10');
 input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
});
await act(async()=>button('Save Product').click());const saved=calls.find(c=>c.input.action==='saveCatalog').input.values;assert.deepEqual(saved.bundleConfig.volumePricing,{kind:'percent',scope:'option',tiers:[{min:2,value:10}]});assert.deepEqual(saved.bundleConfig.customSetting,{keep:true});assert.equal(saved.bundleConfig.lowStockThreshold,3);assert.equal(saved.stock,7);assert.equal(saved.variants[0].id,'v1');assert.equal(saved.variants[0].stock,7);assert.equal(saved.variants[0].imageUrl,'tgmedia:original');assert.equal(saved.variants[0].formula,'amyl');assert.equal(saved.variants[1].stock,0);assert.equal(saved.variants[1].name,'0.30 ml');assert.equal(saved.price,Math.min(...saved.variants.map(v=>v.price)));assert.match(document.body.textContent,/Product updated/);

// Quick changes must retain every other variant and use the original snapshot.
assert.equal(button('Receive'),undefined);
await act(async()=>document.querySelector('[aria-label="Manage Bottle"]').click());
await act(async()=>button('History').click());
assert.match(document.body.textContent,/No edits yet/);
assert.equal(calls.some(c=>c.input.action==='journal'),false);
await act(async()=>button('Receive').click());
async function enterQuantity(q){
 const input=document.querySelector('article input[type=number]');
 await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,String(q));input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
}
await enterQuantity(3);
await act(async()=>button('Save Stock').click());
const receipt=calls.at(-2).input;
assert.equal(receipt.operation,'Receive');
assert.equal(receipt.expected.stock,7);
assert.equal(receipt.values.stock,10);
assert.equal(receipt.values.variants[0].stock,10);
assert.equal(receipt.values.variants[1].stock,0);
await act(async()=>button('Deduct').click());
await enterQuantity(11);
assert.equal(button('Save Stock').disabled,true);
await act(async()=>button('Price').click());
await enterQuantity(99.50);
await act(async()=>button('Save Price').click());
assert.equal(calls.at(-2).input.values.variants[0].price,99.5);
assert.equal(calls.at(-2).input.values.stock,10);
await act(async()=>root.unmount());console.log('PASS: real catalog editor persists selected matrix prices immediately, verifies read-back, and general Save preserves derived totals, retains product bundle metadata, images, formula, IDs and stock, and reloads catalog.');
