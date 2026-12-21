import test from 'node:test';
import assert from 'node:assert/strict';
import {syncTable,pageSource,reconcile} from './native-projection.mjs';

for (const [table,total] of [['media_assets',335],['orders',131],['account_history',106],['customers',20],['products',0]]) {
  test(table + ' covers all rows including exact boundaries', async () => {
    let cursor = 0;
    let fail = table === 'account_history';
    const count = await syncTable(table, async (args,size) => {
      assert.equal(args.offset,cursor);
      assert.equal(args.singlePage,true);
      if (table === 'media_assets') assert.equal(size,1);
      if (fail && cursor === 5) {
        fail = false;
        throw new Error('Terminated: Wall timer exceeded');
      }
      const rows = Math.min(total - cursor,size);
      cursor += rows;
      return {synchronized:true,tables:[table],rows};
    }, async () => {});
    assert.equal(count,total);
    assert.equal(fail,false);
  });
}
test('reject wrong credentials, changed contract and invalid output', async () => {
  await assert.rejects(reconcile('wrong'),/Unexpected TGCloud/);
  assert.throws(() => pageSource({},5),/contract/);
  await assert.rejects(syncTable('orders',async () => ({})),/Unexpected/);
});
test('bound retries and reject permanent errors', async () => {
  for (const status of [500,400,403]) {
    let attempts = 0;
    await assert.rejects(syncTable('orders',async () => {
      attempts++;
      throw Object.assign(new Error('failure'),{status});
    },async () => {}),/offset 0/);
    assert.equal(attempts,status === 500 ? 7 : status === 400 ? 2 : 1);
  }
});
