// Run from validated Checkout. Credentials are never printed or deployed as source.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
const file=process.argv[2]||'/storage/emulated/0/DEVELOPER/prime_hybrid_keys.env';
const text=fs.readFileSync(file,'utf8');
const section=text.includes('PayPal Checkout')?text.split('PayPal Checkout')[1].split(/Maya Checkout/i)[0]:text;
const value=patterns=>{for(const pattern of patterns){const match=pattern.exec(section);if(match)return match[1].trim().replace(/^["']|["']$/g,'');}return '';};
const clientId=value([/PAYPAL_CLIENT_ID\s*=\s*(\S+)/i,/CLIENT_ID\s*=\s*(\S+)/i,/Client ID\s*:\s*(\S+)/i]);
const secret=value([/PAYPAL_(?:CLIENT_)?SECRET\s*=\s*(\S+)/i,/SECRET_KEY\s*=\s*(\S+)/i,/Secret Key\s*:\s*(\S+)/i]);
if(!clientId||!secret)throw Error('PayPal Client ID and Secret Key are missing from the private file.');
const mode=process.argv[3]||'live';
if(!['live','sandbox'].includes(mode))throw Error('Environment must be live or sandbox.');
process.env.TGCLOUD_DEBUG='0';
const cliRoot=path.join(os.homedir(),'primenetworkphbot/node_modules/@tgcloud/cli');
const {runFunction}=await import(pathToFileURL(path.join(cliRoot,'src/api/endpoints.js')));
const {scanFiles}=await import(pathToFileURL(path.join(cliRoot,'src/core/scanner.js')));
const {readWd}=await import(pathToFileURL(path.join(cliRoot,'src/core/workdir.js')));
const {pathToModule}=await import(pathToFileURL(path.join(cliRoot,'src/core/snapshot.js')));
const token=process.env.TGCLOUD_TOKEN||JSON.parse(fs.readFileSync('.tgcloud/credentials','utf8')).token;
const sources=Object.fromEntries(scanFiles().map(file=>[pathToModule(file),readWd(file)]));
try {
 const result=await runFunction(token,'endpoints/createPaymentSession',sources,{provider:'paypal',action:'configure',clientId,secret,environment:mode},{initData:{user:{id:1085949511}}});
 console.log(JSON.stringify(result.result));
} catch(error) {
 // Management errors can carry request data; output only a fixed safe code.
 const reason=String(error.message||'Provider rejected the configuration').replaceAll(clientId,'[redacted]').replaceAll(secret,'[redacted]').slice(0,250);
 console.error('PayPal configuration failed: '+reason);
 process.exitCode=1;
}
