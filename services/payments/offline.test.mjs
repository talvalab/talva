import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { address, devKey, parseTLV, payload, signDev, txId } from '../../packages/sdk/index.ts';
import { offlineBody, prepareOffline, reconcileOffline, verifyOffline } from './offline.mjs';
import { OfflineJournal } from './offline-journal.mjs';
import { disconnectedDemo } from './offline-demo.mjs';

const genesis = 'b'.repeat(64);
const payer = devKey(), payee = devKey(), other = devKey();
const sender = address(payer.id), recipient = address(payee.id);
const tlv = '0.125000000000000001', expected = {genesis, sender, recipient, tlv};
const transfer = {genesis, sender:payer.id, to:payee.id, value:parseTLV(tlv),
  kind:'transfer', nonce:'2', expiry:'1000'};
const alternate = (changes={}) => signDev(payer, payload({...transfer, ...changes}));
const wire = alternate();
const id = txId(wire);
const fee = String(21000 + 4*Buffer.byteLength(wire));
const receipt = {txId:id, sender:payer.id, payer:payer.id, kind:'transfer', status:'success',
  value:parseTLV(tlv), to:payee.id, height:112, fee, gasUsed:fee};

function fixture(overrides={}) {
  return {
    genesis, height:100, nonce:'2', balance:parseTLV('1'), calls:0,
    async status() {return {genesis:this.genesis, height:this.height};},
    async account(accountId) {return {id:accountId, nonce:this.nonce, balance:this.balance};},
    async get(path) {
      assert.equal(path, '/v1/receipts/'+id);
      if (this.receipt !== undefined) return this.receipt;
      throw Object.assign(Error('missing'), {status:404});
    },
    async submit(raw) {
      assert.equal(raw,wire);
      this.calls++;
      this.height=112;
      this.nonce='3';
      this.receipt=receipt;
      return receipt;
    }, ...overrides
  };
}
function journalAt(t,path=':memory:') {
  const journal = new OfflineJournal(path);
  if(t.openJournals)t.openJournals.push(journal);
  else t.after(()=>journal.close());
  return journal;
}
function directory(t) {
  const path=mkdtempSync(join(tmpdir(),'talva-offline-'));
  t.openJournals=[];
  t.after(()=>{
    for(const journal of t.openJournals)journal.close();
    rmSync(path,{recursive:true,force:true});
  });
  return path;
}

test('native offline body and ML-DSA-65 signature encode exact terms without claiming settlement', async () => {
  const ctx=await prepareOffline(fixture(), sender);
  assert.equal(ctx.height,100);
  assert.equal(ctx.expiry,'1000');
  const body=offlineBody(ctx.snapshot,expected);
  assert.equal(body,payload(transfer));
  const payment=verifyOffline(signDev(payer,body),expected);
  assert.equal(payment.state,'signed-unsettled');
  assert.equal(payment.tlv,tlv);
  assert.equal(payment.feeAtlv,fee);
  assert.equal(payment.maxFeeAtlv,'100000');
  const demo=await disconnectedDemo();
  assert.equal(demo.duplicateRecordedAgain,false);
  assert.equal(demo.state,'signed-unsettled');
});

test('invalid, inconsistent, changed or insufficient account snapshots fail closed',async()=>{
  await assert.rejects(prepareOffline(fixture({async status(){return {genesis,height:this.height++};}}),sender));
  await assert.rejects(prepareOffline(fixture({height:Number.MAX_SAFE_INTEGER}),sender));
  await assert.rejects(prepareOffline(fixture({nonce:'0'}),sender));
  const {snapshot}=await prepareOffline(fixture({balance:String(BigInt(parseTLV(tlv))+99999n)}),sender);
  assert.throws(()=>offlineBody(snapshot,expected),/insufficient/);
  const good=(await prepareOffline(fixture(),sender)).snapshot;
  for(const alteration of [{sender:address(other.id)},{genesis:'c'.repeat(64)},{recipient:sender},
    {tlv:'-1'},{tlv:'0'},{tlv:'0.0000000000000000001'}])
    assert.throws(()=>offlineBody(good,{...expected,...alteration}));
  for(const tamper of [good+' ',good.repeat(5),good.replace('talva-devnet-1','mainnet'),good.replace('100]','0]')])
    assert.throws(()=>offlineBody(tamper,expected));
});

test('the verifier rejects substituted terms, detached identities, altered signatures and unrelated operations',()=>{
  const tampered=JSON.parse(wire);
  tampered[2]=(tampered[2].startsWith('a')?'b':'a')+tampered[2].slice(1);
  for(const raw of [JSON.stringify(tampered),wire+'\n',wire.repeat(2),alternate({kind:'delegate'}),
    alternate({maxFeePerGas:'2'}),alternate({gasLimit:'120000'}),alternate({nonce:'0'}),
    alternate({value:'1'}),alternate({expiry:String(BigInt(Number.MAX_SAFE_INTEGER)+1n)})])
    assert.throws(()=>verifyOffline(raw,expected));
  for(const term of [{sender:address(other.id)},{recipient:address(other.id)},{sender:undefined},
    {tlv:'0.125'},{genesis:'a'.repeat(64)}])assert.throws(()=>verifyOffline(wire,{...expected,...term}));
  assert.throws(()=>verifyOffline(alternate({to:payer.id}),{...expected,recipient:sender}));
});

test('journal reopens with first record intact and rejects conflicting signatures on the same sender nonce',t=>{
  const path=join(directory(t),'journal.sqlite');
  const j=new OfflineJournal(path);
  assert.equal(j.receive(wire,expected).recordedNow,true);
  j.close();
  const otherJournal=journalAt(t,path);
  assert.equal(otherJournal.receive(wire,expected).recordedNow,false);
  assert.throws(()=>otherJournal.receive(alternate({value:'1'}),{...expected,tlv:'0.000000000000000001'}),/Conflicting/);
  assert.throws(()=>otherJournal.receive(alternate({to:other.id}),{...expected,recipient:address(other.id)}),/Conflicting/);
  assert.equal(otherJournal.receive(alternate({nonce:'3'}),expected).recordedNow,true);
  const pin='a'.repeat(64);
  assert.equal(otherJournal.receive(alternate({genesis:pin}),{...expected,genesis:pin}).recordedNow,true);
});

test('only exact, previously journaled, explicitly confirmed transfers can be submitted',async t=>{
  const client=fixture(),j=journalAt(t);
  const status=await reconcileOffline(client,wire,expected);
  assert.equal(status.state,'unconfirmed');
  await assert.rejects(j.submit(client,wire,expected,id),/never recorded/);
  j.receive(wire,expected);
  await assert.rejects(j.submit(client,wire,expected,genesis),/exact verified/);
  await assert.rejects(reconcileOffline(client,wire,expected,{txId:id,reserve:()=>false}),/not reserved/);
  assert.equal(client.calls,0);
  const paid=await j.submit(client,wire,expected,id);
  assert.equal(paid.state,'node-observed');
  assert.equal(paid.assurance,'trusted-node-only');
  assert.equal(paid.receiptHeight,112);
  assert.deepEqual(await j.submit(client,wire,expected,id),paid);
  assert.equal(client.calls,1);
});

test('a lost reply and parallel clients cannot trigger two submissions from the same journal',async t=>{
  const path=join(directory(t),'journal.sqlite');
  const a=journalAt(t,path),b=journalAt(t,path);
  a.receive(wire,expected);
  const client=fixture({async submit(){this.calls++;throw Error('lost reply');}});
  const results=await Promise.allSettled([a.submit(client,wire,expected,id),b.submit(client,wire,expected,id)]);
  assert.equal(results.filter(r=>r.value?.state==='submission-unknown').length,1);
  assert.match(results.find(r=>r.reason).reason.message,/already attempted/);
  const c=journalAt(t,path);
  assert.equal(c.receive(wire,expected).attempted,true);
  await assert.rejects(c.submit(client,wire,expected,id),/already attempted/);
  assert.equal(client.calls,1);
  client.height=1100;
  client.receipt=receipt;
  assert.equal((await reconcileOffline(client,wire,expected)).state,'node-observed');
});

test('expired, conflicting or stale contexts never authorize a send',async t=>{
  const j=journalAt(t);
  j.receive(wire,expected);
  for(const [client,state] of [[fixture({height:1000}),'expired-unresolved'],
    [fixture({nonce:'3'}),'nonce-unresolved'],[fixture({nonce:'1'}),'nonce-unresolved']]){
    assert.equal((await j.submit(client,wire,expected,id)).state,state);
    assert.equal(client.calls,0);
  }
  for(const source of [{height:0},{balance:'1'},{genesis:'e'.repeat(64)},
    {async status(){return {genesis,height:this.height--};}},
    {async account(){return {id:other.id,nonce:'2',balance:'1'};}},
    {async get(){throw Object.assign(Error('unavailable'),{status:500});}}]){
    const client=fixture(source);
    await assert.rejects(j.submit(client,wire,expected,id));
    assert.equal(client.calls,0);
  }
  assert.equal(j.receive(wire,expected).attempted,false);
});

test('malformed or mismatched node receipts are never accepted, including a null 200 response',async()=>{
  for(const patch of [{txId:genesis},{sender:payee.id},{payer:other.id},{kind:'claim'},{to:other.id},
    {value:'1'},{fee:'1'},{gasUsed:1},{height:1001},{height:0},{height:2.1},{status:'reverted'},null]){
    const client=fixture({height:1001,receipt:patch===null?null:{...receipt,...patch}});
    await assert.rejects(reconcileOffline(client,wire,expected),/receipt does not match/);
  }
  const client=fixture({height:111,receipt});
  await assert.rejects(reconcileOffline(client,wire,expected),/receipt does not match/);
});

test('CLI can prepare and inspect in a disconnected process and refuses to overwrite a body',async t=>{
  const tmp=directory(t),snap=join(tmp,'snapshot'),out=join(tmp,'body'),file=join(tmp,'wire');
  const run=(...args)=>spawnSync(process.execPath,[join(import.meta.dirname,'offline-cli.mjs'),...args],
    {encoding:'utf8',env:{...process.env,TALVA_GENESIS:genesis,TALVA_RPC:'disabled'},timeout:10000});
  writeFileSync(snap,(await prepareOffline(fixture(),sender)).snapshot);
  assert.equal(run('body',snap,sender,recipient,tlv,out).status,0);
  assert.equal(readFileSync(out,'utf8'),payload(transfer));
  assert.notEqual(run('body',snap,sender,recipient,tlv,out).status,0);
  writeFileSync(file,wire+'\n');
  const result=run('inspect',file,sender,recipient,tlv);
  assert.equal(result.status,0);
  assert.equal(JSON.parse(result.stdout).txId,id);
  assert.notEqual(run('inspect',file,sender,recipient,'1').status,0);
  assert.notEqual(run('snapshot',sender,snap).status,0);
});
