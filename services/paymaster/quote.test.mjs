import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {price,quote,inspect} from './index.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ml-dsa-65');
const id=createHash('sha256').update('TALVA/account/v1\0').update(publicKey.export({type:'spki',format:'der'}).subarray(-1952)).digest('hex');
const policy={sponsor:{id,nonce:'4',keyVersion:1,balance:'200000'},payer:{id:'1'.repeat(64),keyVersion:1,nonce:'2'},
 merchant:{id:'2'.repeat(64),keyVersion:1},token:'0x'+'3'.repeat(40),genesis:'4'.repeat(64),height:'12',
 observedCodeHash:'5'.repeat(64),expectedCodeHash:'5'.repeat(64),amount:'10',consent:'68',
 rate:{numerator:'1',denominator:'3000',spreadBps:'100'}};
const data='6700273f'+['2'.repeat(40),'a',id.slice(-40),'44'].map(x=>x.padStart(64,'0')).join('');
const b=['talva-tx','1','talva-devnet-1','771811',policy.genesis,'evm-call',policy.payer.id,'0x'+'1'.repeat(40),'ml-dsa-65','1','2','14',policy.token,'0',data,'100000','2','0',''];
const signed=quote(b,policy,privateKey);
test('explicit quote, exact ceiling, original body unsigned',()=>{
 assert.equal(inspect(signed,policy,publicKey).maxTokenCharge,'68');
 assert.equal(b[18],'');
 assert.throws(()=>price({...policy.rate,denominator:'0',gasLimit:'21000',maxFeePerGas:'2'}));
});
test('reject stale, changed, unsupported code, insolvent, unapproved and other-network quotes',()=>{
 for(const change of [{height:'14'},{sponsor:{...policy.sponsor,nonce:'5'}},{sponsor:{...policy.sponsor,balance:'1'}},
 {rate:{...policy.rate,spreadBps:'101'}},{observedCodeHash:'9'.repeat(64)},{consent:'67'},{genesis:'a'.repeat(64)}])
   assert.throws(()=>inspect(signed,{...policy,...change},publicKey));
 for(let i=0;i<19;i++)assert.throws(()=>inspect(signed.with(i,signed[i]+'0'),policy,publicKey));
 assert.throws(()=>quote(b.with(14,'a9059cbb'+data.slice(8)),policy,privateKey));
});

test('quote checks exact completed wire size before any signing',()=>{
  const policy2={...policy,consent:'1000'};
  const limits={gasLimit:'70000',maxFeePerGas:'2'};
  const cap=price({...policy.rate,...limits}).maxTokenCharge;
  const small=b.with(15,limits.gasLimit).with(14,data.slice(0,-64)+BigInt(cap).toString(16).padStart(64,'0'));
  assert.throws(()=>quote(small,policy2,privateKey),/policy rejected/);
  const gas=Number(b[15]);
  const wire=JSON.stringify([signed,'0'.repeat(3904),'0'.repeat(6618)]);
  assert(gas>21000+4*Buffer.byteLength(wire));
  assert.equal(inspect(signed,policy,publicKey).maxTokenCharge,'68');
});
