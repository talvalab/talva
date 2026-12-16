import {Devnet,devKey,parseTLV} from './index.ts';
import assert from 'node:assert/strict';
const c=await Devnet.connect(process.env.TALVA_RPC);
const a=devKey(),b=devKey();
const tx=async(key:typeof a,op:Parameters<Devnet['sendDev']>[1])=>{
  const result=await c.sendDev(key,op);console.log(JSON.stringify(result));assert.equal(result.status,'success');
};
await tx(a,{kind:'register'});await tx(b,{kind:'register'});
const before=await c.account(b.id),value=parseTLV('0.25');
await tx(a,{kind:'transfer',to:b.id,value});
assert.equal(BigInt((await c.account(b.id)).balance),BigInt(before.balance)+BigInt(value));
console.log('PASS: received exactly 0.25 development TLV');
