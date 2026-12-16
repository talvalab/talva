import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createSite} from '../../apps/site/server.mjs';
import {PaperWallet} from './paper-wallet.mjs';

test('site paper wallet: authenticate, trade, reserve, cancel, revoke session',async t=>{
 const server=createSite();
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const wallet=new PaperWallet({origin});
 let cookie='';
 const call=async(path,data,overrides={})=>{
  const res=await fetch(origin+'/api/market/'+path,{
    ...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)}),
    headers:{...(data===undefined?{}:{'Content-Type':'application/json',Origin:origin}),
      ...(cookie?{Cookie:cookie}:{}),...overrides}});
  if(res.headers.has('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0];
  return {code:res.status,body:await res.json()};
 };
 const issue=async(action,terms)=>{
   await delay(330);
   const result=await call('challenge',{action,terms});
   assert.equal(result.code,200);
   const challenge=result.body.challenge;
   return {challenge,proof:wallet.approve(challenge)};
 };
 const confirm=async(action,terms)=>call('confirm',await issue(action,terms));
 assert.equal((await fetch(origin+'/market/')).status,200);
 assert.equal((await call('snapshot')).body.balances,null);
 assert.equal((await call('challenge',{action:'order',terms:{}})).code,401);
 assert.equal((await call('challenge',{action:'login',terms:{}},{Origin:'http://localhost:10000'})).code,403);
 const auth=await confirm('login',{});
 assert.equal(auth.code,200);
 assert.equal(auth.body.account,wallet.account);
 assert.equal(auth.body.simulation,true);
 const buy=await confirm('order',{side:'buy',type:'ioc',price:'1.10',quantity:'2'});
 assert.equal(buy.code,200);
 assert.equal(buy.body.receipt.status,'filled');
 assert.equal(buy.body.receipt.filled,'2.00');
 const order=await confirm('order',{side:'buy',type:'limit',price:'0.50',quantity:'2'});
 assert.equal(order.code,200);
 assert.equal(order.body.receipt.status,'open');
 const cancel=await issue('cancel',{id:order.body.receipt.id});
 const removed=await call('confirm',cancel);
 assert.equal(removed.code,200);
 assert.equal(removed.body.receipt.status,'cancelled');
 assert.equal(removed.body.orders.length,0);
 await delay(330);
 assert.equal((await call('confirm',cancel)).code,400);
 const out=await call('logout',{});
 assert.equal(out.body.account,null);
 assert.equal((await call('snapshot')).body.balances,null);
 assert.equal((await call('confirm',cancel)).code,400);
});
