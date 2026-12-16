import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {bridge,transfer,wallet} from './companion.mjs';
import {mac} from './auth.mjs';
import {address,devKey,payload,signDev,txId} from '../../packages/sdk/index.ts';

const key=devKey(), to=address('3'.repeat(64)), genesis='a'.repeat(64);
const defaults={balance:'10000000000000000100000'};
function receipt(wire){
  const gas=String(21000+4*Buffer.byteLength(wire));
  return {status:'success',height:9,txId:txId(wire),sender:key.id,payer:key.id,gasUsed:gas,fee:gas,
    kind:'transfer',to:to.slice(7,71),value:'1000000000000000000'};
}
function session({sign=body=>signDev(key,body),submit,clock=Date.now}={}){
  let count=0;
  const client={genesis,status:async()=>({height:10,genesis}),account:async()=>defaults,
    prepare:async(id,op)=>payload({sender:id,genesis,...op,expiry:'110',nonce:'0'}),
    submit:async wire=>{count++;return submit?submit(wire):receipt(wire)}};
  const handle=wallet({id:key.id,client,now:clock,approve:(pin,body)=>{assert.equal(pin,genesis);return sign(body)}});
  return {count:()=>count,snapshot:()=>handle({nonce:'x'}),send:ticket=>handle({nonce:'x',ticket,to,amount:'1'}),handle};
}
test('exact devnet address, canonical fixed point, reserved maximum fee',()=>{
  assert.equal(transfer(to,'0.000000000000000001',key.id,'100001').value,'1');
  for(const value of [0,'0','1e3','1.0000000000000000001','+1','01','0.000000000000000002'])
    assert.throws(()=>transfer(to,value,key.id,'100001'));
  for(const addr of [to.slice(0,-1),to.replace('3','2'),address(key.id),'0x'+'a'.repeat(40)])
    assert.throws(()=>transfer(addr,'1',key.id,defaults.balance));
});
test('session pins public identity and issues one-use tickets',async()=>{
  const s=session(),view=await s.snapshot();
  assert.equal(view.address,address(key.id));
  assert.equal(view.tlv,'10000.0000000000001');
  assert.equal(view.fee,'0.0000000000001');
  await assert.rejects(s.handle({nonce:'x',rpc:'http://example.com'}));
  await assert.rejects(s.send('wrong'));
  assert.equal((await s.send(view.ticket)).state,'review');
  await assert.rejects(s.send(view.ticket));
  assert.equal((await s.snapshot()).ticket,'');
  await tick();
  assert.equal((await s.snapshot()).state,'success');
  assert.equal(s.count(),1);
});
test('superseded or expired ticket cannot request approval',async()=>{
  let now=0;
  const s=session({clock:()=>now});
  const old=await s.snapshot(),next=await s.snapshot();
  await assert.rejects(s.send(old.ticket));
  now=120000;
  await assert.rejects(s.send(next.ticket));
  assert.equal(s.count(),0);
});
test('cancelled, malformed, altered or late approvals never broadcast',async()=>{
  let now=0;
  for(const sign of [()=>{throw Error()},()=>'',body=>signDev(key,body.replace('"110"','"111"')),body=>{now+=130000;return signDev(key,body)}]){
    const s=session({clock:()=>now,sign});
    await s.send((await s.snapshot()).ticket);
    await tick();
    assert.equal((await s.snapshot()).state,'cancelled');
    assert.equal(s.count(),0);
  }
});
test('lost acknowledgement preserves tx ID and prevents automatic retry',async()=>{
  const s=session({submit:()=>{throw Error()}});
  await s.send((await s.snapshot()).ticket);
  await tick();
  const view=await s.snapshot();
  assert.equal(view.state,'unknown');
  assert.match(view.hash,/^[a-f0-9]{64}$/);
  assert.equal(view.ticket,'');
  assert.equal(s.count(),1);
});
test('fixed origin, host, route, MAC, replay and signed replies on real loopback',async t=>{
  const ext='p'.repeat(32),secret='a'.repeat(32),origin='chrome-extension://'+ext;
  const server=bridge(ext,secret,session().handle);
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>server.close());
  const data=JSON.stringify({nonce:crypto.randomUUID()});
  const tag=await mac(secret,'request',data);
  const {request}=await import('node:http');
  const post=({site=origin,host='127.0.0.1:19463',path='/wallet',sig=tag,body=data}={})=>new Promise((resolve,reject)=>{
    const r=request({host:'127.0.0.1',port:server.address().port,method:'POST',path,
      headers:{Host:host,Origin:site,'Content-Type':'application/json','X-Talva':sig,'Content-Length':Buffer.byteLength(body)}},res=>{
        let raw='';res.on('data',c=>raw+=c);res.on('end',()=>resolve({raw,status:res.statusCode,h:res.headers}));
      });
    r.on('error',reject);r.end(body);
  });
  for(const x of [{site:'https://example.org'},{site:origin+'a'},{host:'localhost:19463'},{path:'/send'},{sig:'f'.repeat(64)},{body:data+' '},{body:'x'.repeat(513)}])
    assert.equal((await post(x)).status,403);
  const response=await post();
  assert.equal(response.status,200);
  assert.equal(response.h['access-control-allow-origin'],origin);
  assert.equal(response.h['access-control-expose-headers'],'X-Talva');
  assert.equal(response.h['x-talva'],await mac(secret,JSON.parse(data).nonce,response.raw));
  assert.equal((await post()).status,403);
});
test('no remote site grants, exposed resources, page scripts or external RPC',async()=>{
  const manifest=JSON.parse(await readFile(new URL('manifest.json',import.meta.url),'utf8'));
  for(const field of ['content_scripts','externally_connectable','web_accessible_resources'])
    assert.equal(manifest[field],undefined);
  assert.deepEqual(manifest.host_permissions,['http://127.0.0.1/*']);
  assert.match(manifest.content_security_policy.extension_pages,/connect-src http:\/\/127\.0\.0\.1:19463;/);
});
test('mismatched transfer receipts never show success or allow another ticket',async()=>{
  for(const bad of [{to:key.id},{value:'2'},{txId:'b'.repeat(64)},{kind:'register'},{sender:'5'.repeat(64)},
    {payer:'5'.repeat(64)},{status:'reverted'},{height:0},{height:11},{height:'9'},{gasUsed:'1'},{fee:'1'}]){
    const s=session({submit:async wire=>({...receipt(wire),...bad})});
    await s.send((await s.snapshot()).ticket);
    await tick();
    const view=await s.snapshot();
    assert.equal(view.state,'unknown');
    assert.equal(view.ticket,'');
    assert.equal(s.count(),1);
  }
});

test('restart reconciles a persisted unknown transfer without signing or resending',async()=>{
  const {pendingJournal}=await import('./journal.mjs');
  const {tmpdir}=await import('node:os');
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'talva-send-test-'));
  try{
    const path=join(dir,'vault.pending-transfer.json');
    let broadcasts=0, observed, visibility='missing', head=10;
    const client={genesis,status:async()=>({height:head,genesis}),account:async()=>defaults,
      prepare:async(id,op)=>payload({sender:id,genesis,...op,expiry:'110',nonce:'0'}),
      submit:async wire=>{
        broadcasts++;
        const record=pendingJournal(path,key.id,genesis).read();
        assert.equal(record.hash,txId(wire)); // durable before any submit
        assert.equal(record.expiry,'110');
        observed=receipt(wire);
        assert.equal(record.gas,observed.gasUsed);
        throw Error('reply lost');
      },
      get:async()=>{
        if(visibility==='missing')throw Error('unavailable');
        if(visibility==='wrong')return {...observed,value:'7'};
        if(visibility==='future')return {...observed,height:11};
        if(visibility==='late')return {...observed,height:111};
        return {...observed,height:110};
      }
    };
    const open=()=>wallet({id:key.id,client,journal:pendingJournal(path,key.id,genesis),approve:(_,body)=>signDev(key,body)});
    const view={nonce:'x'};
    const first=open();
    await first({...view,ticket:(await first(view)).ticket,to,amount:'1'});
    await tick();
    assert.equal((await first(view)).state,'unknown');
    const next=open();
    assert.equal((await next(view)).ticket,'');
    visibility='wrong';
    assert.equal((await next(view)).state,'unknown');
    visibility='future';
    assert.equal((await next(view)).state,'unknown');
    head=111;
    visibility='late';
    assert.equal((await next(view)).state,'unknown');
    assert.equal(pendingJournal(path,key.id,genesis).read().expiry,'110');
    visibility='visible';
    assert.equal((await next(view)).state,'success');
    assert.equal(pendingJournal(path,key.id,genesis).read(),null);
    assert.equal(broadcasts,1);
  }finally{await rm(dir,{recursive:true,force:true})}
});
