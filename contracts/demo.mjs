import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {Devnet,devKey,accountId,handle,envelope} from '../packages/sdk/index.ts';
import {Merchant,receive} from '../services/payments/index.mjs';
import {price,quote,inspect} from '../services/paymaster/index.mjs';
import {prepare,action,reconcile} from './issuer/codec.mjs';
import {compile,hash} from './compile.mjs';

const c=await Devnet.connect(process.env.TALVA_RPC,process.env.TALVA_DEMO_GENESIS);
const genesis=c.genesis;
const localKey=()=>{
  const {privateKey:key,publicKey}=generateKeyPairSync('ml-dsa-65');
  const pk=publicKey.export({type:'spki',format:'der'}).subarray(-1952).toString('hex');
  return {id:accountId(pk),key,pk,publicKey};
};
function signed(k,body){return envelope(body,k.pk,sign(null,Buffer.from(body),k.key).toString('hex'));}
async function success(p){
  const r=await p;
  console.log(r.kind,r.txId,r.status);
  assert.equal(r.status,'success');
  return r;
}
async function send(k,op){return success(c.submit(signed(k,await c.prepare(k.id,op))));}

const admins=[localKey(),localKey(),localKey()];
const payer=localKey(),sponsor=localKey(),merchant=devKey();
for(const k of [...admins,payer,sponsor])await send(k,{kind:'register'});
await success(c.sendDev(merchant,{kind:'register'}));
const artifact=compile(),kit=prepare(artifact,genesis,admins.map(k=>handle(k.id)));
const deploy=await send(admins[0],{kind:'evm-create',data:kit.deploy.slice(2),gasLimit:'8000000'});
const token=deploy.contractAddress;
assert.match(token,/^0x[0-9a-f]{40}$/);
async function runtime(){
  const {code}=await c.get('/v1/contracts/'+token);
  assert.match(code,/^0x[0-9a-f]+$/);
  const normalized=Buffer.from(code.slice(2),'hex');
  const seen=new Set();
  for(const refs of Object.values(artifact.immutableReferences)){
    const values=new Set();
    for(const {start,length} of refs){
      values.add(normalized.subarray(start,start+length).toString('hex'));
      normalized.fill(0,start,start+length);
    }
    assert.equal(values.size,1);
    seen.add([...values][0]);
  }
  assert.deepEqual(seen,new Set([genesis,artifact.metadataHash]));
  assert.equal(normalized.toString('hex'),artifact.runtimeTemplate);
  return hash(Buffer.from(code.slice(2),'hex'));
}
const expectedCodeHash=await runtime();
const call=data=>({kind:'evm-call',to:token,data:data.slice(2)});
const mint=await send(admins[0],call(kit.govern(token,0,action.mint,handle(payer.id),100000000n,
  (await c.status()).height+100,admins.slice(0,2).map(({key},slot)=>({key,slot})))));
const ordinary=await send(payer,call(kit.encode('transfer',handle(merchant.id),1000000n)));
const store=new Merchant();
const head=(await c.status()).height;
const amount='5000000';
const invoice=store.open({id:randomBytes(32).toString('hex'),genesis,token,payer:payer.id,recipient:merchant.id,amount,expiry:head+200},head);
mkdirSync(new URL('build/',import.meta.url),{recursive:true});
await QRCode.toFile(fileURLToPath(new URL('build/dev-invoice.png',import.meta.url)),invoice.uri);
const rate={numerator:'1',denominator:'1000',spreadBps:'100'};
const gasLimit='500000',maxFeePerGas='1';
const fee=price({...rate,gasLimit,maxFeePerGas});
const policy={genesis,token,amount,rate,consent:'505',expectedCodeHash,observedCodeHash:await runtime(),
  payer:await c.account(payer.id),merchant:await c.account(merchant.id),sponsor:await c.account(sponsor.id),height:String(head)};
const op={...call(kit.encode('sponsoredTransfer',handle(merchant.id),amount,handle(sponsor.id),fee.maxTokenCharge)),gasLimit,maxFeePerGas};
const unsigned=JSON.parse(await c.prepare(payer.id,op));
const quoted=quote(unsigned,policy,sponsor.key);
inspect(quoted,policy,sponsor.publicKey);
console.log('Dev-only quote: TTUSD base units per atlv',rate,fee,'invoice',invoice.uri);
const paid=await success(c.submit(signed(payer,JSON.stringify(quoted))));
assert.equal((await c.account(payer.id)).balance,policy.payer.balance);
assert.equal(BigInt(policy.sponsor.balance)-BigInt((await c.account(sponsor.id)).balance),BigInt(paid.fee));
assert.equal(store.settle(invoice.id,{genesis,head:(await c.status()).height,receipt:paid}).state,'finalized');
const hook=generateKeyPairSync('ml-dsa-65'),receiver=new DatabaseSync(':memory:');
await store.deliver(hook.privateKey,msg=>receive(receiver,hook.publicKey,msg,(_,event)=>{
  assert.equal(event.state,'finalized');assert.equal(event.tx,paid.txId);
}));
receiver.close();store.close();
// Same program, but principal would exhaust payer funds before reimbursement.
// Both token legs must roll back. Consensus still charges the sponsor for work.
const failedPolicy={...policy,amount:'93999495',height:String((await c.status()).height),
  sponsor:await c.account(sponsor.id),payer:await c.account(payer.id)};
const tooLarge={...op,...call(kit.encode('sponsoredTransfer',handle(merchant.id),failedPolicy.amount,handle(sponsor.id),fee.maxTokenCharge))};
const invalidPayment=quote(JSON.parse(await c.prepare(payer.id,tooLarge)),failedPolicy,sponsor.key);
const failed=await c.submit(signed(payer,JSON.stringify(invalidPayment)));
assert.equal(failed.status,'reverted');
assert.equal(failed.logs?.length??0,0);
assert.ok(BigInt(failed.fee)>0n);
for(const k of ['payer','sponsor']){
  const before=failedPolicy[k],after=await c.account(before.id);
  assert.equal(BigInt(after.nonce),BigInt(before.nonce)+1n);
  assert.equal(BigInt(before.balance)-BigInt(after.balance),k==='payer'?0n:BigInt(failed.fee));
}
console.log('Confirmed sponsored revert',failed.txId,'atlv charged',failed.fee);
const burn=await send(payer,call(kit.encode('burn',1000000n)));
const result=reconcile(kit.coder,token,[deploy,mint,ordinary,paid,failed,burn]);
assert.equal(result.supply,99000000n);
assert.equal(result.balances.get(handle(merchant.id)),6000000n);
assert.equal(result.balances.get(handle(sponsor.id)),505n);
console.log(JSON.stringify({token,expectedCodeHash,supply:String(result.supply),invoice:invoice.id,status:'observed',sponsorFeeAtlv:paid.fee}));
