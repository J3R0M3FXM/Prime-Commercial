import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const text = readFileSync('cloudflare/prime-admin-gateway/src/index.mjs','utf8');
const source = ts.createSourceFile('index.mjs',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
for (const statement of source.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    const name = declaration.name.getText(source);
    assert.doesNotMatch(name,/pending|promise|inflight|tail/i,`Module state ${name} must not retain request-owned asynchronous work`);
    const initializer = declaration.initializer;
    if (!initializer || ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) continue;
    assert.doesNotMatch(initializer.getText(source),/\bPromise\b|\bfetch\s*\(|\bsetTimeout\s*\(/,`Module state ${name} must contain only completed values, never I/O or promises`);
  }
}
assert.match(text,/const value = await executeLiveCall/,'Read cache entries must be populated only after execution resolves');
assert.doesNotMatch(text,/liveRunAfter|liveCooldownUntil|cloud\.telegram\.org|\/manage\//,'Interactive transport must not use administrative pacing or APIs');
console.log('PASS: module state contains no pending promises or I/O; read caches store resolved values without administrative API pacing.');
