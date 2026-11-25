import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=readFileSync('tgcloud/lib/auth.js','utf8').replace(/^import.*\n/gm,'').replaceAll('export ','');
class EndpointError extends Error { constructor(message,options){super(message);this.code=options.code;} }
const db={select(){return {from(){return {where(){return {async get(){return {value:['123']};}};}};}};}};
const {requireAdmin,verifiedNativeAdmin}=new Function('db','EndpointError','eq','systemSettings',source+';return {requireAdmin,verifiedNativeAdmin};')(db,EndpointError,()=>null,{});
assert.equal((await requireAdmin({initData:{user:{id:123}}})).id,123);
await assert.rejects(requireAdmin({initData:{user:{id:456}}}),e=>e.code==='ADMIN_REQUIRED');
await assert.rejects(requireAdmin({}),e=>e.code==='AUTH_REQUIRED');
const claim={verified:true,role:'admin',staffId:'staff-1'};
assert.equal((await requireAdmin({nativeAdminSession:claim})).id,'staff-1');
for(const invalid of [{...claim,verified:false},{...claim,verified:'true'},{...claim,role:'customer'},{...claim,staffId:''},{...claim,staffId:'x'.repeat(129)}]) {
 assert.equal(verifiedNativeAdmin({nativeAdminSession:invalid}),null);
 await assert.rejects(requireAdmin({nativeAdminSession:invalid}),e=>e.code==='AUTH_REQUIRED');
}
console.log('PASS: configured Telegram admins, unauthorized users, verified runtime native claims, invalid role/verification/identity rejection.');
