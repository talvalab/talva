import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {feeReview, overview, inspectReceipt, watchAccount} from './network.mjs';

const genesis='a'.repeat(64), stateRoot='b'.repeat(64), txId='c'.repeat(64), account='d'.repeat(64);
const chain='talva-devnet-1';
test('pinned read-only overview distinguishes accrued fees, pool and watched balance and degrades safely',async t=>{
  const requests=[];
  let mode='ok', reads=0;
  const server=createServer((q,r)=>{
    assert.equal(q.method,'GET');
    requests.push(q.url);
    const payload=q.url==='/v1/status'?
      {network:chain,chainId:771811,genesis:mode==='wrong'||(mode==='changed'&&++reads>=2)?'f'.repeat(64):genesis,
        stateRoot:mode==='different-root'&&++reads>=2?'f'.repeat(64):stateRoot,
        height:mode==='advanced'&&++reads>=2?4:3,supply:'120000000000000000001',burned:'0',
        fees:{company:'3',ecosystem:'25',rewards:'1',burn:'0'},pools:{companyFees:'2'}}:
      q.url==='/v1/receipts'?{[txId]:{txId,fee:'29',height:2}}:
      q.url==='/v1/receipts/'+txId?{txId,height:2,status:'success',fee:'29',value:'1',sender:account,to:'e'.repeat(64),kind:'transfer'}:
      q.url==='/v1/validators'?[{id:account,power:100,bond:'1000000000000000000'}]:
      {id:mode==='wrong-account'?txId:account,balance:'123456789012345678901'};
    r.setHeader('Content-Type','application/json');r.end(JSON.stringify(payload));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const {port}=server.address();
  const result=()=>overview(chain,port,genesis,account);
  const unpinned=await overview(chain,port,null,account);
  assert.equal(unpinned.state,'unpinned');assert.deepEqual(requests,[]);
  assert.equal(unpinned.treasury.accruedProtocolFees,null);
  const good=await result();
  assert.equal(good.snapshotStable,true);
  assert.deepEqual(good.treasury,{asset:'TLV',denomination:'atlv',accruedProtocolFees:'3',creditedProtocolPool:'2',
    watchedAccount:{id:account,balance:'123456789012345678901',scope:'watch-only',observedAt:good.observedAt},
    spendAuthorization:'not-enabled'});
  assert.equal(good.review.matches,false);
  assert.equal(good.validators.rows[0].power,100);
  assert.equal((await overview(chain,port,genesis,account,{height:4,stateRoot})).state,'inconsistent');
  assert.equal((await overview(chain,port,genesis,account,{height:3,stateRoot:genesis})).fees,undefined);
  assert.equal((await inspectReceipt(txId,chain,port,genesis)).expectedCompanyFee,'2');
  assert.equal((await watchAccount(account,chain,port,genesis)).balance,'123456789012345678901');
  mode='wrong-account';assert.equal((await result()).treasury.watchedAccount,null);
  mode='wrong';requests.length=0;
  const wrong=await result();
  assert.equal(wrong.state,'wrong-genesis');assert.equal(wrong.fees,undefined);
  assert.deepEqual(requests,['/v1/status']);
  await assert.rejects(watchAccount(account,chain,port,genesis));
  await assert.rejects(inspectReceipt(txId,chain,port,genesis));
  mode='changed';reads=0;assert.equal((await result()).fees,undefined);
  mode='different-root';reads=0;assert.equal((await result()).state,'inconsistent');
  mode='advanced';reads=0;
  const mixed=await result();
  assert.equal(mixed.snapshotStable,false);
  assert.equal(mixed.treasury.watchedAccount,null);
  assert.equal(mixed.review.matches,undefined);
  assert.equal(mixed.validators.rows,undefined);
});

test('fee review independently reconciles all four buckets, cumulative burn and both pools',()=>{
  const receipts=Object.fromEntries(['1','9','19'].map((fee,i)=>{
    const txId=String(i).repeat(64);
    return [txId,{txId,height:i+1,fee}];
  }));
  const fees={company:'1',ecosystem:'1',burn:'1',rewards:'26'};
  const s={height:3,fees,burned:'1',pools:{companyFees:'1',ecosystemFees:'1'},splitTotal:'29'};
  const result=feeReview(s,receipts);
  assert.equal(result.matches,true);
  assert.deepEqual(result.expectedFees,fees);
  for(const patch of [
    {fees:{...fees,ecosystem:'2',rewards:'25'}},
    {fees:{...fees,burn:'0',rewards:'27'},burned:'0'},
    {fees:{...fees,rewards:'27'}},
    {fees:undefined},
    {burned:'2'},
    {pools:{companyFees:'1'}},
    {pools:{...s.pools,ecosystemFees:'2'}},
  ])assert.equal(feeReview({...s,...patch},receipts).matches,false);
});
test('fee review permits uninitialized zero-fee pools but not invalid balances',()=>{
  const s={height:1,fees:{company:'0',ecosystem:'0',burn:'0',rewards:'0'},burned:'0',splitTotal:'0',pools:{}};
  assert.equal(feeReview(s,{}).matches,true);
  assert.equal(feeReview(s,{[txId]:{txId,height:1,fee:'0'}}).matches,true);
  assert.equal(feeReview({...s,pools:{ecosystemFees:null}},{}).matches,false);
});
