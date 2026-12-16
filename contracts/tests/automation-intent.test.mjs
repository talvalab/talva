import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sandbox,sponsor,payee,executor,relayer,partner,other,startBalance}
  from '../automation/sandbox.mjs';

const terms=[1,executor,payee,100,110,10,140];
const missing='0x1234567812345678123456781234567812345678';
const reserved='0x'+'101'.padStart(40,'0');
async function setup(){
  const f=await sandbox();
  const c=await f.deploy('TalvaIntent');
  return {...f,c};
}
const locked=async(c,amount)=>{
  assert.equal(await c.read('totalLocked'),amount);
  assert.equal(await c.balance(),amount);
};

test('Intent demands a future finite schedule, whole periods, exact escrow and the next nonce',async()=>{
  const {c,balance}=await setup();
  for(const [start,step,end,amount,escrow] of [
    [100,10,130,100,300n],[110,10,110,100,300n],[110,0,140,100,300n],[110,10,139,100,300n],
    [110,10,140,0,0n],[110,10,140,100,299n],[110,10,140,100,301n],[110,10,140,100,0n],
    [110,1,367,1,257n],[110,2591991,2592101,100,100n]
  ]){
    await c.call(sponsor,'open',[1,executor,payee,amount,start,step,end],escrow,'InvalidSchedule');
  }
  for(const nonce of [0,2,77])await c.call(sponsor,'open',[nonce,...terms.slice(1)],300n,'WrongNonce');
  assert.equal(await c.read('lastNonce',sponsor),0n);
  await locked(c,0n);
  const {events}=await c.call(sponsor,'open',[1,executor,payee,1,110,1,366],256n);
  assert.equal(events[0].args.funded,256n);
  await c.call(sponsor,'open',[2,executor,payee,1,110,2591990,2592100],1n);
  assert.equal(await balance(sponsor),startBalance-257n);
  await locked(c,257n);
});

test('Intent requires three distinct plain registered addresses and cannot call contracts',async()=>{
  const {c,markAsContract}=await setup();
  for(const [actor,to] of [[sponsor,payee],[executor,sponsor],[executor,executor]])
    await c.call(sponsor,'open',[1,actor,to,...terms.slice(3)],300n,'InvalidSchedule');
  await markAsContract(partner);
  for(const who of [missing,reserved,partner]){
    await c.call(sponsor,'open',[1,who,payee,...terms.slice(3)],300n,'NotPlainPQAccount');
    await c.call(sponsor,'open',[1,executor,who,...terms.slice(3)],300n,'NotPlainPQAccount');
  }
  await c.call(missing,'open',terms,0n,'NotPlainPQAccount');
  await locked(c,0n);
});

test('Intent locks every payment to the named executor, beneficiary, owner, nonce and current slot',async()=>{
  const {c,advance,balance}=await setup();
  await c.call(sponsor,'open',terms,300n);
  await c.call(sponsor,'open',terms,300n,'WrongNonce');
  advance(109);
  await c.call(executor,'execute',[sponsor,1,0],0n,'Inactive');
  advance(110);
  for(const actor of [sponsor,payee,relayer,partner])
    await c.call(actor,'execute',[sponsor,1,0],0n,'Unauthorized');
  await c.call(executor,'execute',[other,1,0],0n,'Inactive');
  await c.call(executor,'execute',[sponsor,2,0],0n,'Inactive');
  await c.call(executor,'execute',[sponsor,1,1],0n,'WrongSlot');
  await locked(c,300n);
  for(const [slot,h] of [[0,110],[1,120],[2,139]]){
    advance(h);
    const {events}=await c.call(executor,'execute',[sponsor,1,slot]);
    const amount=BigInt(slot+1)*100n;
    assert.equal(events[0].args.recipient.toLowerCase(),payee);
    assert.equal(events[0].args.amount,100n);
    assert.equal(events[0].args.remaining,300n-amount);
    await c.call(executor,'execute',[sponsor,1,slot],0n,slot===2?'Inactive':'WrongSlot');
    assert.equal(await balance(payee),startBalance+amount);
    await locked(c,300n-amount);
    assert.equal(await balance(executor),startBalance);
  }
  assert.equal((await c.read('schedules',sponsor,1)).closed,true);
  await c.call(sponsor,'revoke',[1],0n,'Inactive');
  advance(140);
  await c.call(relayer,'expire',[sponsor,1],0n,'Inactive');
  assert.equal(await balance(sponsor),startBalance-300n);
});

test('Intent skips missed installments without catch-up and returns unspent funds at expiry once',async()=>{
  const {c,balance,advance}=await setup();
  await c.call(sponsor,'open',terms,300n);
  advance(120);
  await c.call(executor,'execute',[sponsor,1,0],0n,'WrongSlot');
  await c.call(executor,'execute',[sponsor,1,1]);
  advance(139);
  await c.call(relayer,'expire',[sponsor,1],0n,'Inactive');
  await locked(c,200n);
  advance(140);
  await c.call(executor,'execute',[sponsor,1,2],0n,'Inactive');
  const {events}=await c.call(relayer,'expire',[sponsor,1]);
  assert.equal(events[0].args.refund,200n);
  assert.equal(await balance(sponsor),startBalance-100n);
  assert.equal(await balance(payee),startBalance+100n);
  assert.equal(await balance(relayer),startBalance);
  await c.call(sponsor,'expire',[sponsor,1],0n,'Inactive');
  await c.call(sponsor,'revoke',[1],0n,'Inactive');
  await locked(c,0n);
});

test('Intent revocation is terminal and cannot affect another owner or a later schedule',async()=>{
  const {c,balance,advance}=await setup();
  await c.call(sponsor,'open',terms,300n);
  await c.call(sponsor,'open',[2,...terms.slice(1)],300n);
  await c.call(partner,'open',[1,other,payee,...terms.slice(3)],300n);
  await locked(c,900n);
  advance(111);
  await c.call(executor,'execute',[sponsor,1,0]);
  await c.call(executor,'revoke',[1],0n,'Inactive');
  await c.call(sponsor,'revoke',[1]);
  await c.call(sponsor,'revoke',[1],0n,'Inactive');
  await c.call(sponsor,'open',terms,300n,'WrongNonce');
  await c.call(executor,'execute',[partner,1,0],0n,'Unauthorized');
  await c.call(other,'execute',[partner,1,0]);
  await c.call(partner,'revoke',[1]);
  advance(120);
  await c.call(executor,'execute',[sponsor,1,1],0n,'Inactive');
  await c.call(executor,'execute',[sponsor,2,1]);
  await locked(c,200n);
  await c.call(sponsor,'revoke',[2]);
  await locked(c,0n);
  assert.equal(await balance(sponsor),startBalance-200n);
  assert.equal(await balance(partner),startBalance-100n);
  assert.equal(await balance(payee),startBalance+300n);
});

test('Intent checks identity again at execution and restores state on rejected operations',async()=>{
  const {c,advance,accounts,balance}=await setup();
  await c.call(sponsor,'open',terms,300n);
  advance(110);
  for(const account of [executor,payee,sponsor]){
    accounts.delete(account);
    await c.call(executor,'execute',[sponsor,1,0],0n,'NotPlainPQAccount');
    assert.equal((await c.read('schedules',sponsor,1)).nextSlot,0n);
    await locked(c,300n);
    accounts.add(account);
  }
  await c.call(executor,'execute',[sponsor,1,0]);
  accounts.delete(executor);
  accounts.delete(payee);
  await c.call(sponsor,'revoke',[1]);
  assert.equal(await balance(sponsor),startBalance-100n);
  await locked(c,0n);
});

test('Intent revocation in the same block respects transaction order without double credit',async()=>{
  for(const payFirst of [false,true]){
    const {c,balance,advance}=await setup();
    await c.call(sponsor,'open',terms,300n);
    advance(110);
    if(payFirst)await c.call(executor,'execute',[sponsor,1,0]);
    await c.call(sponsor,'revoke',[1]);
    await c.call(executor,'execute',[sponsor,1,0],0n,'Inactive');
    await locked(c,0n);
    const paid=payFirst?100n:0n;
    assert.equal(await balance(payee),startBalance+paid);
    assert.equal(await balance(sponsor),startBalance-paid);
  }
});
