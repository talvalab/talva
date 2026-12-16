// Exercise the two contracts without network access or wallet keys.
import assert from 'node:assert/strict';
import {id} from 'ethers';
import {sandbox,council,sponsor,payee,executor,relayer,partner,startBalance} from './sandbox.mjs';

const env=await sandbox();
const TLV=10n**18n;
const dao=await env.deploy('TalvaDAO',[council,3n*TLV],5n*TLV);
const intent=await env.deploy('TalvaIntent');
const proposal=await dao.call(council[0],'propose',[payee,2n*TLV,id('Talva test project 01')]);
const [proposalId]=proposal.result;
const {executionStart}=proposal.events[0].args;
for(const voter of council.slice(0,5))await dao.call(voter,'vote',[proposalId,true]);
assert.equal(await dao.read('reserved'),2n*TLV);

await intent.call(sponsor,'open',[1,executor,partner,TLV,105,10,135],3n*TLV);
env.advance(105);
await intent.call(executor,'execute',[sponsor,1,0]);
await intent.call(executor,'execute',[sponsor,1,0],0n,'WrongSlot');
env.advance(115);
await intent.call(executor,'execute',[sponsor,1,1]);
await intent.call(sponsor,'revoke',[1]);
assert.equal(await env.balance(partner),startBalance+2n*TLV);
assert.equal(await intent.balance(),0n);

env.advance(Number(executionStart)-1);
await dao.call(relayer,'execute',[proposalId],0n,'WrongPhase');
env.advance(Number(executionStart));
await dao.call(relayer,'execute',[proposalId]);
await dao.call(relayer,'execute',[proposalId],0n,'WrongPhase');
assert.equal(await env.balance(payee),startBalance+2n*TLV);
env.advance(Number(await dao.read('endsAt')));
await dao.call(relayer,'close');
assert.equal(await env.balance(sponsor),startBalance-4n*TLV);
assert.equal(await dao.balance(),0n);
console.log(JSON.stringify({
  mode:'Isolated EVM fixture with artificial time and account registry. No network or real funds.',
  dao:{proposalId,yes:5,members:9,paidAtlv:String(await dao.read('disbursed')),earlyAndRepeatRefused:true},
  intent:{paidAtlv:String(await env.balance(partner)-startBalance),returnedAtlv:String(TLV),replayRefused:true},
  remainingEscrowAtlv:String(await dao.balance()+await intent.balance())
},null,2));
