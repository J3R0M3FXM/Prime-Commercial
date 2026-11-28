import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import ts from 'typescript';

const root=process.cwd();
const gateway=readFileSync('cloudflare/prime-admin-gateway/src/index.mjs','utf8');
const allowlist=gateway.match(/const LIVE_ENDPOINTS = new Set\(\[([\s\S]*?)\]\)/)[1];
const allowed=new Set([...allowlist.matchAll(/'([^']+)'/g)].map(match=>match[1]));
const deployed=new Set(readdirSync('tgcloud/endpoints').filter(name=>name.endsWith('.js')&&name!=='health.js').map(name=>name.slice(0,-3)));
assert.deepEqual([...allowed].filter(name=>!['getPosBootstrap','health'].includes(name)).sort(),[...deployed].sort(),'Every deployed feature endpoint must be available through the native transport');
const visited=new Set(),calls=new Map();
function follow(path) {
  if(visited.has(path))return;visited.add(path);
  const text=readFileSync(path,'utf8'),source=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true);
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(source)==='callServerless'&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0])){
      const name=node.arguments[0].text;
      assert.ok(allowed.has(name),`${relative(root,path)} requests ${name}, missing from the native transport`);
      if(!calls.has(name))calls.set(name,new Set());calls.get(name).add(relative(root,path));
    }
    if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)){
      const name=node.moduleSpecifier.text;
      if(name.startsWith('@/')||name.startsWith('.')){
        const base=name.startsWith('@/')?resolve(root,name.slice(2)):resolve(dirname(path),name);
        const file=[base,base+'.tsx',base+'.ts',base+'.mjs',base+'.js',resolve(base,'index.tsx'),resolve(base,'index.ts')].find(file=>/\.(tsx?|m?js)$/.test(file)&&existsSync(file));
        if(file)follow(file);
      }
    }
    ts.forEachChild(node,visit);
  }visit(source);
}
follow(resolve('app/admin/page.tsx'));
assert.ok(visited.size>60,'Audit must include transitive shared Admin components and helpers');
assert.ok(calls.size>30,'Audit must include the complete Admin request surface');
assert.doesNotMatch(gateway,/not migrated|const defaults = \{|devices: \[\], sessions: \[\]/,'Gateway must not substitute empty native placeholders for real Admin data');
const entry=readFileSync('app/telegram-entry.tsx','utf8');
assert.match(entry,/screen = <AdminPage \/>/,'APK and Mini App must render the same AdminPage');
console.log(`PASS: shared AdminPage, ${visited.size} transitive source files, ${calls.size} reachable literal endpoint calls, all ${deployed.size} deployed feature endpoints allowed; no native placeholder responses.`);
if(process.argv.includes('--inventory'))for(const [name,files] of [...calls].sort())console.log(`${name}: ${[...files].join(', ')}`);
