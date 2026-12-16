import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {accountId,address,handle,parseRequest,paymentRequest as sdkRequest,parseTLV} from '../../packages/sdk/index.ts';
import {accountQuery,balanceSnapshot,example,formatAmount,inspectRequest,paymentRequest,validateAddress} from './model.mjs';
import {walletServer} from './server.mjs';

const genesis='b'.repeat(64),other='c'.repeat(64);
const publicKey='ab'.repeat(1952),id=accountId(publicKey),display=address(id);
async function listen(t,server){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections()});
  return 'http://127.0.0.1:'+server.address().port;
}
test('mobile requests match the SDK exactly through 18 decimal places',async()=>{
  for(const value of ['1','0.000000000000000001','9.000020001','999999999.999999999999999999','1000000000']){
    const uri=await paymentRequest(display,value);
    assert.equal(uri,sdkRequest(id,parseTLV(value)));
    assert.deepEqual(parseRequest(uri),{id,value:parseTLV(value)});
    assert.deepEqual(await inspectRequest(uri),{address:display,amount:value,atlv:parseTLV(value)});
  }
  assert.equal(formatAmount('0'),'0');
  assert.equal(await validateAddress(await example()),await example());
});
test('reject corrupted, reserved or wrong-network addresses and ambiguous requests',async()=>{
  for(const invalid of [display.slice(0,-1)+(display.endsWith('0')?'1':'0'),display.slice(1),
    address('f'.repeat(24)+'0'.repeat(40)),display.toUpperCase(),'tlv1'+display.slice(7)])
    await assert.rejects(validateAddress(invalid));
  for(const amount of ['0','+1','1e5','-1','1.','0.0000000000000000001','1000000001','01',' 2','2,1'])
    await assert.rejects(paymentRequest(display,amount));
  for(const value of ['1&atlv=8','1#memo','+1','0','01','1.1','%31','1000000000000000000000000001'])
    await assert.rejects(inspectRequest('talva:'+display+'?atlv='+value));
});
test('client rejects stale network and account changes in a balance response',async()=>{
  const query=await accountQuery(display,genesis);
  const snapshot={...query,atlv:'123000000000000000',height:7};
  assert.deepEqual(balanceSnapshot(query,snapshot),{tlv:'0.123',height:7});
  for(const change of [{network:'elsewhere'},{chainId:'1'},{genesis:other},{address:await example()},
    {atlv:'001'},{atlv:1},{height:-1}])assert.throws(()=>balanceSnapshot(query,{...snapshot,...change}));
  await assert.rejects(accountQuery(display,'A'.repeat(64)));
});
test('wallet service is loopback-only with an exact request allowlist and no generic chain proxy',async t=>{
  for(const value of ['','https://example.com','http://localhost:19145','http://127.0.0.1:18545/v1','http://127.0.0.1:65536'])
    assert.throws(()=>walletServer({TALVA_RPC:value}));
  assert.throws(()=>walletServer({TALVA_GENESIS:'bad'}));
  const url=await listen(t,walletServer({}));
  for(const path of ['/worker.js','/app.webmanifest','/wallet-192.png','/wallet-512.png','/qr.mjs','/']){
    const r=await fetch(url+path);
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal(r.headers.has('access-control-allow-origin'),false);
    await r.arrayBuffer();
  }
  for(const path of ['/server.mjs','/model.test.mjs','/api/status','/v1/tx','/v1/receipts/1','/?atlv=1','/worker.js?x=1']){
    const r=await fetch(url+path);
    assert.equal(r.status,404);
  }
  const badHost=request(url,{headers:{Host:'untrusted.example'}});
  const reply=once(badHost,'response');
  badHost.end();
  assert.equal((await reply)[0].statusCode,403);
  assert.equal((await fetch(url+'/api/balance')).status,403);
  const headers={origin:url,'content-type':'application/json','x-talva-view':'1'};
  const r=await fetch(url+'/api/balance',{method:'POST',headers,body:'{}'});
  assert.equal(r.status,503);
  assert.equal(r.headers.get('cache-control'),'no-store');
});

test('pinned balance adapter calls only vetted GET routes and rejects genesis drift or a false identity',async t=>{
  const calls=[];
  let change=false,badKey=false,index=0;
  const rpc=await listen(t,createServer((req,res)=>{
    calls.push([req.method,req.url]);
    const status={network:'talva-devnet-1',chainId:771811,genesis:change&&index===1?other:genesis,height:15};
    const user={id,publicKey:badKey?'23'.repeat(1952):publicKey,handle:handle(id),keyVersion:1,nonce:'1',balance:'2500000000000000000'};
    if(req.url==='/v1/status')index++;
    res.end(JSON.stringify(req.url==='/v1/status'?status:user));
  }));
  const base=await listen(t,walletServer({TALVA_RPC:rpc,TALVA_GENESIS:genesis}));
  const query=await accountQuery(display,genesis),body=JSON.stringify(query);
  const send=(text=body,origin=base)=>fetch(base+'/api/balance',{method:'POST',body:text,
    headers:{origin,'content-type':'application/json','x-talva-view':'1'}});
  assert.equal((await send(body,'https://example.com')).status,403);
  assert.equal((await send(' '.repeat(401))).status,413);
  for(const invalid of [body.replace(genesis,other),body.replace('771811','1'),
    body.replace('devnet-1','devnet-2'),body.replace('{','{"address":"x",'),body.replace(display,'bad')])
    assert.equal((await send(invalid)).status,400);
  assert.equal(calls.length,0);
  const res=await send();
  assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.deepEqual(await res.json(),{...query,atlv:'2500000000000000000',height:15});
  assert.deepEqual(calls,[['GET','/v1/status'],['GET','/v1/accounts/'+id],['GET','/v1/status']]);
  change=true;index=0;
  assert.equal((await send()).status,502);
  badKey=true;change=false;
  assert.equal((await send()).status,502);
  assert.ok(calls.every(([method])=>method==='GET'));
});
