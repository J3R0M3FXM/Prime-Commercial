import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export async function runtimeFixture() {
  const database=new DatabaseSync(':memory:');
  database.exec(readFileSync('cloudflare/prime-admin-gateway/migrations/0003_native_runtime.sql','utf8'));
  database.exec('CREATE TABLE native_runtime_config(id TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const userId='1085949511';const secret='native-runtime-test-secret-'.repeat(3);
  const initData=new URLSearchParams({user:JSON.stringify({id:Number(userId)}),auth_date:String(Math.floor(Date.now()/1000)),start_param:'native_'+'a'.repeat(32)}).toString();
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt']);const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(userId)},key,new TextEncoder().encode(initData));
  database.prepare('INSERT INTO native_runtime_credentials VALUES(?,?,?)').run(userId,JSON.stringify({iv:Array.from(iv),data:Array.from(new Uint8Array(data))}),Date.now()+3600000);
  const db={prepare(sql){let values=[];return {bind(...args){values=args;return this;},async first(){return database.prepare(sql).get(...values)||null;},async all(){return {results:database.prepare(sql).all(...values)};},async run(){return database.prepare(sql).run(...values);}};},async batch(statements){database.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());database.exec('COMMIT');return results;}catch(error){database.exec('ROLLBACK');throw error;}}};
  return {database,initData,env:{ADMIN_DB:db,ADMIN_TELEGRAM_USER_IDS:userId,NATIVE_RUNTIME_SECRET:secret}};
}
