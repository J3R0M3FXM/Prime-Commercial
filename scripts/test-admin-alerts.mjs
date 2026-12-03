import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {adminAlertState,adminAlertText} from '../cloudflare/prime-admin-gateway/src/index.mjs';
const order={id:'order',orderNumber:'PRIME-123',status:'Pending',paymentStatus:'Unpaid',workflow:{stage:'review'}};
const baseline=adminAlertState('order',order);
for(let i=0;i<50;i++)assert.equal(adminAlertState('order',{...order,updatedAt:i,version:i}),baseline);
assert.notEqual(adminAlertState('order',{...order,paymentStatus:'Paid'}),baseline);
assert.notEqual(adminAlertState('order',{...order,workflow:{stage:'payment_review'}}),baseline);
assert.match(adminAlertText('order',order).title,/PRIME-123.*Pending/);
assert.match(adminAlertText('order',order).body,/Unpaid.*Open Orders/);
const dir=mkdtempSync(join(tmpdir(),'prime-alert-policy-'));
try {
 writeFileSync(join(dir,'AlertPolicyTest.java'),`import ph.primenetwork.prime.smsbridge.AdminAlertPolicy;
public class AlertPolicyTest { public static void main(String[] args) {
 String seen="";int notifications=0;long now=10000000L;
 for(int i=0;i<50;i++){String signature="Order PRIME-123 · Pending\\nPending · Unpaid";if(AdminAlertPolicy.changed(seen,signature)){notifications++;seen=signature;}}
 if(notifications!=1)throw new AssertionError("Repeated poll alerts");
 if(!AdminAlertPolicy.changed(seen,"Order PRIME-123 · Confirmed"))throw new AssertionError("Status transition lost");
 if(AdminAlertPolicy.notificationId("order:123")!=AdminAlertPolicy.notificationId("order:123"))throw new AssertionError();
 if(AdminAlertPolicy.notificationId("order:123")==AdminAlertPolicy.notificationId("order:124"))throw new AssertionError();
 if(AdminAlertPolicy.recent(now-600001L,now)||AdminAlertPolicy.recent(now+60001L,now)||!AdminAlertPolicy.recent(now,now))throw new AssertionError("Stale backlog");
 if(!AdminAlertPolicy.quiet(now-30000L,now)||AdminAlertPolicy.quiet(now-300001L,now))throw new AssertionError("Burst cooldown");
 System.out.println("PASS: actual native alert policy deduplicates 50 polls, uses stable entity IDs, rejects old backlog and quiets bursts.");
}}`);
 execFileSync('javac',['-d',dir,'android/app/src/main/java/ph/primenetwork/prime/smsbridge/AdminAlertPolicy.java',join(dir,'AlertPolicyTest.java')]);
 process.stdout.write(execFileSync('java',['-cp',dir,'AlertPolicyTest'],{encoding:'utf8'}));
 const source=readFileSync('android/app/src/main/java/ph/primenetwork/prime/smsbridge/ListenerService.java','utf8');
 for(const required of ['polling.compareAndSet(false,true)','polling.set(false)','AdminAlertPolicy.changed','AdminAlertPolicy.notificationId','AdminAlertPolicy.quiet','setOnlyAlertOnce(true)','adminAlertPolicyV2'])assert.ok(source.includes(required));
} finally {rmSync(dir,{recursive:true,force:true});}
console.log('PASS: semantic server alert changes and order-specific action text.');
