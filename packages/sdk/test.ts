import test from 'node:test';
import assert from 'node:assert/strict';
import {Devnet,address,decodeAddress,devKey,decode,formatTLV,paymentRequest,parseRequest,parseTLV,payload,signDev,verifyEnvelope,txId} from './index.ts';
import {sponsorDev,verifySponsor} from './index.ts';

test('Native SDK validates addresses, envelopes, origins and exact sponsorship terms',async()=>{
  const a=devKey(),b=devKey();
  assert.notEqual(a.id,b.id);assert.equal(decodeAddress(address(a.id)),a.id);
  assert.throws(()=>decodeAddress(address(a.id).replace(/^tlvdev/,'tlvtst')));
  assert.throws(()=>decodeAddress(address(a.id).slice(0,-1)+'g'));
  assert.equal(parseTLV('1.000000000000000001'),'1000000000000000001');
  assert.equal(formatTLV('1000000000000000001'),'1.000000000000000001');
  assert.deepEqual(parseRequest(paymentRequest(b.id,'55')),{id:b.id,value:'55'});
  for(const s of ['1e3','00','0.0000000000000000001','+1','-1','1.0 ','','9'.repeat(80)])assert.throws(()=>parseTLV(s));
  const op={kind:'transfer' as const,genesis:'1'.repeat(64),sender:a.id,to:b.id,value:'1234',nonce:'2',expiry:'18'};
  const body=payload(op);const wire=signDev(a,body);
  assert.equal(verifyEnvelope(wire)[6],a.id);assert.equal(txId(wire).length,64);
  assert.throws(()=>verifyEnvelope(wire.replace('1234','1235')));
  assert.throws(()=>signDev(b,body));
  for(const bad of [' '+body,body+'\n',body.replace('ml-dsa-65','secp256k1'),body.replace('devnet','mainnet'),body.replace('1234','01234'),body.replace('1234','-1'),body.replace('1234','0')])assert.throws(()=>decode(bad));
  for(const bad of [{...op,gasLimit:'99999999'},{...op,sponsor:'anything'},{...op,nonce:'18446744073709551616'},{...op,kind:'mystery' as const}]){
    assert.throws(()=>payload(bad as typeof op));
  }
  for(const op of [{kind:'register'},{kind:'evm-create',data:'6000'},{kind:'evm-call',to:'0x'+'0'.repeat(40),data:'01'},{kind:'delegate',to:b.id,value:'1'},{kind:'undelegate',to:b.id,value:'1'},{kind:'withdraw'},{kind:'claim'}] as const){
   const body=payload({...op,genesis:'1'.repeat(64),sender:b.id,nonce:'0',expiry:'18'});assert.equal(verifyEnvelope(signDev(b,body))[5],op.kind)
  }
  await assert.rejects(Devnet.connect('https://example.com'));
  console.log('PASS: codec, checksummed addresses, strict amount parsing, all 8 ML-DSA-65 operations, rejection cases');
  const data='6700273f'+a.id.slice(-40).padStart(64,'0')+'1'.padStart(64,'0')+
   b.id.slice(-40).padStart(64,'0')+(1666667).toString(16).padStart(64,'0');
  const request=payload({...op,kind:'evm-call',data,value:'0',to:'0x'+'1'.repeat(40)});
  const terms={maxTokenCharge:'1666667',numerator:'1',denominator:'3',spreadBps:'0',quoteNonce:'1'};
  const sponsored=sponsorDev(a,request,b,terms);
  verifySponsor(sponsored,b.publicKey);
  assert.throws(()=>verifySponsor(sponsored,a.publicKey));
  assert.throws(()=>sponsorDev(a,body,b,terms));
  assert.throws(()=>sponsorDev(a,request,b,{...terms,maxTokenCharge:'1666666'}));
});
