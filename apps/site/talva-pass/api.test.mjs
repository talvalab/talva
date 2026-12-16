import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {connect} from 'node:net';
import {Interface} from '../../../contracts/node_modules/ethers/lib.esm/index.js';
import {makePassApi,digestHex} from './api.mjs';

const iface=new Interface(['event UseExercised(uint256 indexed tokenId,address indexed user,bytes32 indexed appScope,bytes32 action,bytes32 challenge)']);
const genesis='1'.repeat(64), user='2'.repeat(64), collection='0x'+'3'.repeat(40), txId='4'.repeat(64);
const bytecode='0x6001', runtimeHash=digestHex(Buffer.from(bytecode.slice(2),'hex'));

async function fixture(t) {
  let height=15, time=100, receipt, code=bytecode, pin=genesis;
  let api;
  const server=createServer((req,res)=>api.handleHttp(req,res));
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const client={genesis,status:async()=>({network:'talva-devnet-1',chainId:'771811',genesis:pin,height}),
    get:async path=>path===('/v1/contracts/'+collection)?{code}:receipt};
  api=makePassApi({origin,client,collection,user,tokenId:'1',grantHeight:10,validThroughHeight:30,
    deployTx:'5'.repeat(64),mintTx:'6'.repeat(64),grantTx:'7'.repeat(64),runtimeHash},
    {now:()=>time,random:()=>Buffer.alloc(32,23)});
  const post=(route,body,override={})=>fetch(origin+'/api/talva-pass/'+route,{
    method:'POST',headers:{origin,'content-type':'application/json','x-talva-pass':'v1',...override},body:JSON.stringify(body)});
  function record(challenge,overrides={},fields={}) {
    const scope=api.publicState.appScope, action=api.publicState.action;
    receipt={kind:'evm-call',sender:user,to:collection,txId,status:'success',height:16,value:'0',
      logs:[{address:collection,...iface.encodeEventLog(iface.getEvent('UseExercised'),
        [fields.tokenId??1,fields.account??'0x'+user.slice(-40),fields.scope??scope,fields.action??action,fields.challenge??challenge])}],...overrides};
    height=receipt.height;
  }
  return {api,post,record,origin,port:server.address().port,clock:set=>{time=set;},head:set=>{height=set;},runtime:set=>{code=set;},genesis:set=>{pin=set;}};
}
test('one exact use receipt, rejected replay and fabricated proof',async t=>{
  const f=await fixture(t);
  assert.equal((await f.post('verify',{challenge:'0x'+'f'.repeat(64),txId})).status,400);
  const issue=await f.post('challenge',{});
  assert.equal(issue.status,200);
  const {challenge}=await issue.json();
  f.record(challenge,{}, {action:'0x'+'1'.repeat(64)});
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.record(challenge,{sender:'8'.repeat(64)});
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.record(challenge,{status:'reverted'});
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.record(challenge);
  f.runtime('0x6002');
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.runtime(bytecode);
  f.genesis('9'.repeat(64));
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.genesis(genesis);
  assert.equal((await (await f.post('verify',{challenge,txId})).json()).status,'verified');
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
});
test('cross-origin and closed grants rejected; challenge expiry fails closed',async t=>{
  const f=await fixture(t);
  assert.equal((await f.post('challenge',{},{origin:'https://not-local.invalid'})).status,403);
  assert.equal((await f.post('challenge',{},{'x-talva-pass':'arbitrary'})).status,403);
  assert.equal((await f.post('challenge',{notAllowed:true})).status,400);
  const {challenge}=await (await f.post('challenge',{})).json();
  f.record(challenge);
  f.clock(999999);
  assert.throws(()=>f.api.review(challenge));
  assert.equal((await f.post('verify',{challenge,txId})).status,400);
  f.head(30);
  assert.equal((await f.post('challenge',{})).status,400);
});

test('an incomplete body is closed without leaving the verifier locked',async t=>{
  const f=await fixture(t);
  const sock=connect(f.port,'127.0.0.1');
  t.after(()=>sock.destroy());
  await once(sock,'connect');
  sock.write([
    'POST /api/talva-pass/challenge HTTP/1.1',
    'Host: 127.0.0.1:'+f.port,
    'Origin: '+f.origin,
    'Content-Type: application/json',
    'X-Talva-Pass: v1','Content-Length: 33','','{',
  ].join('\r\n'));
  await once(sock,'close');
  assert.equal((await f.post('challenge',{})).status,200);
});
