import assert from 'node:assert/strict';import fs from 'node:fs';import { webcrypto } from 'node:crypto';
const source=fs.readFileSync('tgcloud/lib/receipt-ocr.js','utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
let row=null;const db={run:async()=>({rowsAffected:1}),get:async()=>row};
const EndpointError=class extends Error{constructor(message,options){super(message);this.code=options?.code}};
const {bindReceiptAnalysis,imageHash}=new Function('db','EndpointError','crypto',source+';return {bindReceiptAnalysis,imageHash}')(db,EndpointError,webcrypto);
const data=Buffer.from('sample actual bytes').toString('base64url');const hash=await imageHash(data);
let bound=await bindReceiptAnalysis(data,'customer',{paymentEvidence:{reference:'435346'},smsEvidence:{matched:true},receiptOcrVerified:true});
assert.equal(bound.receiptOcrVerified,false);assert.equal(bound.paymentEvidence,null);assert.equal(bound.smsEvidence,null);
bound=await bindReceiptAnalysis(data,'customer',{receiptScanId:'forged',paymentEvidence:{reference:'435346'}});assert.equal(bound.receiptOcrVerified,false);
row={analysis:JSON.stringify({receiptOcrVerified:true,receiptImageSha256:hash,paymentEvidence:{reference:'435346'}})};
bound=await bindReceiptAnalysis(data,'customer',{receiptScanId:'stored',paymentEvidence:{reference:'fake'},smsEvidence:{matched:true}});assert.equal(bound.paymentEvidence.reference,'435346');assert.equal(bound.smsEvidence,null);
console.log('PASS: client receipt/SMS claims cleared; only server image-bound scans accepted.');

const {extractReceiptEvidence,RECEIPT_RULE_VERSION}=await import('../tgcloud/lib/payment-evidence.js');
let providerResponse,failedAnalysis='',request;
const settingsDb={
 get:async()=>null,
 run:async(query,params)=>{if(query.includes("status='failed'"))failedAnalysis=params[':analysis'];return {rowsAffected:1}},
 select:()=>({from:()=>({where:key=>({get:async()=>({value:key==='receipt_ocr_provider'?{provider:'ocr_space'}:{apiKey:'private-test-key'}})})})}),
};
const scanner=new Function('db','EndpointError','crypto','fetch','eq','systemSettings','extractReceiptEvidence','RECEIPT_RULE_VERSION',source+';return {scanReceipt}')(settingsDb,EndpointError,webcrypto,async(url,options)=>{request={url,options};return providerResponse;},(_,key)=>key,{key:'key',value:'value'},extractReceiptEvidence,RECEIPT_RULE_VERSION);
const response=(status,result)=>({ok:status>=200&&status<300,status,json:async()=>result});
providerResponse=response(200,{OCRExitCode:1,ParsedResults:[{ParsedText:'GCash\nNov 28, 2026 12:00:00 PM\nAmount Paid: PHP 123.45\nQRPH Invoice No. 001234'}]});
const scanned=await scanner.scanReceipt(data,'image/png','test-customer');
assert.equal(scanned.ocrProvider,'ocr_space');assert.equal(scanned.paymentEvidence.amountCents,12345);assert.equal(scanned.paymentEvidence.reference,'001234');assert.ok(scanned.paymentEvidence.paidAt);assert.match(request.url,/ocr.space/);assert.match(request.options.body,/OCREngine=2/);
for(const [reply,code] of [[response(429,{}),'OCR_PROVIDER_LIMIT'],[response(200,{IsErroredOnProcessing:true,OCRExitCode:99,ErrorMessage:['E550 Invalid API key private-test-key']}),'OCR_AUTH_FAILED'],[response(200,{OCRExitCode:1,ParsedResults:[{ParsedText:''}]}),'OCR_UNREADABLE']]){
 providerResponse=reply;failedAnalysis='';await assert.rejects(scanner.scanReceipt(data,'image/png','test-customer'),error=>error.code===code);
 assert.equal(JSON.parse(failedAnalysis).ocrErrorCode,code);assert.equal(failedAnalysis.includes('private-test-key'),false,'Provider keys must never enter saved failures');
}
console.log('PASS: OCR.space structured extraction, HTTP/provider errors, readable failure codes and secret-free diagnostics.');

const RuntimeEndpointError=class {constructor(description,parameters){this.description=description;this.parameters=parameters;}};
const runtimeScanner=new Function('db','EndpointError','crypto','fetch','eq','systemSettings','extractReceiptEvidence','RECEIPT_RULE_VERSION',fs.readFileSync('tgcloud/lib/receipt-ocr.js','utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'')+';return {scanReceipt}')(settingsDb,RuntimeEndpointError,webcrypto,async()=>response(401,{}),(_,key)=>key,{key:'key',value:'value'},extractReceiptEvidence,RECEIPT_RULE_VERSION);
await assert.rejects(runtimeScanner.scanReceipt(data,'image/png','test-customer'),error=>error.parameters?.code==='OCR_AUTH_FAILED'&&error.description.includes('API key was rejected'));
assert.match(JSON.parse(failedAnalysis).ocrErrorMessage,/API key was rejected/,'Preserve sdk EndpointError.description as a readable failure');
