import {execFileSync} from 'node:child_process';
import {createPublicKey,verify} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {accountId,verifyEnvelope} from '../../../packages/sdk/index.ts';
const d=mkdtempSync(join(tmpdir(),'tlv-native-'));
try{
 const path=join(d,'r\u00e9sum\u00e9-\u10e2\u10d4\u10e1\u10e2\u10d8.vault');
 const [pub,msg,sig,id,wire,known]=execFileSync(join(import.meta.dirname,'../.build/vault-test'+(process.platform==='win32'?'.exe':'')),[path],{encoding:'utf8'}).trim().split(/\r?\n/);
 assert.equal(readFileSync(path).toString('hex',0,8),'544c564401010101');
 assert.equal(Buffer.from(msg,'hex').toString('utf8'),'TLV/test');
 assert.equal(id,accountId(pub));
 const k=createPublicKey({format:'der',type:'spki',key:Buffer.from('308207b2300b0609608648016503040312038207a100'+pub,'hex')});
 assert(verify(null,Buffer.from(msg,'hex'),k,Buffer.from(sig,'hex')));
 assert.equal(verifyEnvelope(wire)[6],id);
 assert(!verify(null,Buffer.from(msg+'aa','hex'),k,Buffer.from(sig,'hex')));
 if(process.platform!=='win32')assert.equal(statSync(path).mode&0o777,0o600);
 assert.equal(known,'e305bb42d858e6e2b0d1b6259a8aa7c9891b14fc0ee58423c5738a7ece7ba10c');
 console.log('PASS: native backup, integrity, parser, ML-DSA native to Node verification');
}finally{rmSync(d,{recursive:true,force:true})}
execFileSync(join(import.meta.dirname,'../.build/talva-connect'+(process.platform==='win32'?'.exe':'')),['--self-test']);
console.log('PASS: native host origin and expiry parser (not browser transport)');
