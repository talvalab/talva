import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hexlify,id,keccak256} from 'ethers';
import {finance,supply,tokenArgs,commitment,event} from './runner.mjs';

const TLV=10n**18n;
const TFX=10n**6n;
function quote(input,x,y){
  return input*9970n*y/(10000n*x+9970n*input);
}

// The same sequence runs in EthereumJS tests and on the local Talva devnet.
// On-chain getter calls are signed transactions and pay gas like any other call.
export async function rehearse(context){
  const {handles,deploy,call,approve,read,advance,balance}=finance(context);
  const [owner,trader,a,b,c]=handles;
  const original=await Promise.all(handles.slice(0,5).map(balance));
  const token=await deploy('TalvaFixedSupply',tokenArgs(owner));
  const pool=await deploy('TalvaSwap',[token.to]);
  assert.equal(await read(pool,'RUNTIME_HASH'),keccak256(token.created.output));

  const native=2n*TLV,tokens=1000n*TFX,deadline=pool.created.height+500;
  await approve(token,owner,pool,tokens);
  const added=await call(pool,owner,'add',[tokens,native,deadline],native);
  event(added,pool,'Liquidity',[owner,true,native,tokens,native]);
  const buy=TLV/2n,tokensOut=quote(buy,native,tokens);
  const rejected=await call(pool,trader,'swap',[true,buy,tokensOut+1n,deadline],buy,'Bounds');
  assert.equal(await balance(pool.to),native);
  const bought=await call(pool,trader,'swap',[true,buy,tokensOut,deadline],buy);
  event(bought,pool,'Swapped',[trader,true,buy,tokensOut]);
  event(bought,token,'Transfer',[pool.to,trader,tokensOut]);
  const sell=50n*TFX,nativeOut=quote(sell,tokens-tokensOut,native+buy);
  await approve(token,trader,pool,sell);
  const sold=await call(pool,trader,'swap',[false,sell,nativeOut,deadline]);
  event(sold,pool,'Swapped',[trader,false,sell,nativeOut]);
  event(sold,token,'Transfer',[trader,pool.to,sell]);
  const endNative=native+buy-nativeOut,endTokens=tokens-tokensOut+sell;
  assert.equal(await balance(pool.to),endNative);
  assert.ok(endNative*endTokens>=native*tokens);
  const removed=await call(pool,owner,'remove',[native,endNative,endTokens,deadline]);
  event(removed,pool,'Liquidity',[owner,false,endNative,endTokens,native]);
  assert.equal(await balance(pool.to),0n);
  assert.equal(await read(token,'balanceOf',pool.to),0n);
  assert.equal(await read(pool,'totalShares'),0n);

  // The borrower uses a portion of the acquired tokens to pay the fixed interest.
  const principal=100n*TFX,due=105n*TFX,collateral=TLV;
  const loan=await deploy('TalvaLend',[token.to,trader,principal,due,collateral,100,100]);
  await approve(token,owner,loan,principal);
  const funded=await call(loan,owner,'fund');
  event(funded,loan,'Transition',[1,0]);
  event(funded,token,'Transfer',[owner,loan.to,principal]);
  await call(loan,a,'borrow',[],collateral,'Denied');
  const borrowed=await call(loan,trader,'borrow',[],collateral);
  event(borrowed,loan,'Transition',[2,borrowed.height+100]);
  event(borrowed,token,'Transfer',[loan.to,trader,principal]);
  assert.equal(await balance(loan.to),collateral);
  await approve(token,trader,loan,due);
  const repaid=await call(loan,trader,'repay');
  event(repaid,loan,'Transition',[3,borrowed.height+100]);
  event(repaid,token,'Transfer',[loan.to,owner,due]);
  assert.equal(await balance(loan.to),0n);
  assert.equal(await read(token,'balanceOf',loan.to),0n);
  const retained=tokensOut-sell+principal-due;
  assert.equal(await read(token,'balanceOf',trader),retained);
  assert.equal(await read(token,'balanceOf',owner),supply-retained);

  const names=await deploy('TalvaID');
  const label='sample7',salt=hexlify(randomBytes(32)),digest=commitment(names.to,trader,label,salt);
  const committed=await call(names,trader,'commit',[digest]);
  event(committed,names,'Committed',[trader,digest]);
  await advance(committed.height+1);
  const leased=await call(names,trader,'reveal',[label,salt]);
  event(leased,names,'Leased',[id(label),trader,label,leased.height+100000]);
  const [resolved,expires]=await read(names,'resolve',label);
  assert.equal(resolved.toLowerCase(),trader);
  assert.equal(expires,BigInt(leased.height+100000));

  const project=id('Talva development grant example'),budget=3n*TLV;
  const grant=await deploy('TalvaGrant',[trader,project,[a,b,c],10,2],budget);
  event(grant.created,grant,'Proposed',[project,trader,budget,[a,b,c]]);
  for(const voter of [a,b,c]){
    const vote=await call(grant,voter,'vote',[project,voter!==c]);
    event(vote,grant,'Voted',[voter,voter!==c]);
  }
  const stream=TLV+1n,flow=await deploy('TalvaFlow',[trader,3],stream);
  event(flow.created,flow,'Opened',[owner,trader,stream,flow.created.height,3]);
  await advance(flow.created.height+3);
  const paid=await call(flow,b,'claim');
  event(paid,flow,'Paid',[trader,stream,stream]);
  assert.equal(await balance(flow.to),0n);
  await advance(Math.max(paid.height,grant.created.height+12));
  const settled=await call(grant,c,'settle');
  event(settled,grant,'Settled',[trader,budget,true]);
  await call(grant,a,'settle',[],0n,'Denied');
  assert.equal(await balance(grant.to),0n);

  const proceeds=stream+budget-buy+nativeOut;
  const final=await Promise.all(handles.slice(0,5).map(balance));
  assert.deepEqual(final,[original[0]-proceeds,original[1]+proceeds,...original.slice(2)]);
  return {contracts:Object.fromEntries([token,pool,loan,names,flow,grant].map(p=>[p.name,p.to])),
    tokenSupply:String(supply),traderTokenUnits:String(retained),traderNetAtlvBeforeGas:String(proceeds),
    ids:{rejectedSwap:rejected.txId,buy:bought.txId,sell:sold.txId,exit:removed.txId,
      repayment:repaid.txId,lease:leased.txId,stream:paid.txId,grant:settled.txId}};
}
