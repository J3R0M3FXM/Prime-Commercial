import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const tables = ['products','customers','payment_methods','promos','warehouses','couriers',
  'support_tickets','charges','account_history','device_registrations','orders','media_assets'];
const ctx = {initData:{user:{id:1085949511}}};
const moduleName = 'endpoints/health';
const original = "const batchSize = table === 'media_assets' ? 1 : 40;";

// Only the temporary CLI run gets a smaller LIMIT. Never push this copy.
export function pageSource(sources, size) {
  const code = sources[moduleName];
  if (code?.split(original).length !== 2 || !code.includes('input?.singlePage === true'))
    throw new Error('Review the changed health pagination contract before syncing');
  return {...sources, [moduleName]:code.replace(original, 'const batchSize = ' + size + ';')};
}

export async function syncTable(table, run, wait = sleep) {
  if (!tables.includes(table)) throw new Error('Unknown projection table');
  let size = table === 'media_assets' ? 1 : table === 'account_history' ? 5 : 10;
  let offset = 0;
  let retries = 0;
  for (;;) {
    let result;
    try {
      result = await run({action:'sync',table,offset,singlePage:true}, size);
    } catch (error) {
      // TGCloud can return a single HTTP 400 on a valid page. Replay it once.
      const transient = (error.status === 400 && retries === 0) || [408,429,500,502,503,504].includes(error.status) ||
        /wall timer exceeded|timed out|fetch failed/i.test(error.message);
      if (!transient || retries >= 6)
        throw new Error(table + ' failed at offset ' + offset + ' (HTTP ' + (error.status || 'unknown') + ')');
      if (![400,429].includes(error.status)) size = Math.max(1, Math.floor(size / 2));
      console.warn('Retrying', table, 'offset', offset, 'page size', size);
      await wait(Math.min(30000, 1000 * 2 ** retries++));
      continue;
    }
    if (result?.synchronized !== true || result.tables?.[0] !== table ||
        !Number.isInteger(result.rows) || result.rows < 0 || result.rows > size)
      throw new Error('Unexpected sync response for ' + table + ' at ' + offset);
    offset += result.rows;
    retries = 0;
    if (result.rows < size) return offset;
  }
}

export async function reconcile(token, selected = tables) {
  if (!token?.startsWith('app8830494959:')) throw new Error('Unexpected TGCloud app');
  // Pinned CLI transport returns structured results without parsing terminal output.
  const {getFiles,runFunction} = await import('./node_modules/@tgcloud/cli/src/api/endpoints.js');
  const {canonical_modules:sources,revision} = await getFiles(token);
  pageSource(sources, 1);
  console.log('TGCloud revision', revision);
  const failures = [];
  for (const table of selected) {
    try {
      const count = await syncTable(table, async (args, size) =>
        (await runFunction(token,moduleName,pageSource(sources,size),args,ctx)).result);
      console.log(table, count, 'rows synchronized');
    } catch (error) {
      failures.push(error.message);
      console.error(error.message);
    }
  }
  if (failures.length) throw new Error('Projection incomplete for ' + failures.length + ' table(s)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await reconcile(process.env.TGCLOUD_TOKEN);
