// A relative illustration of economics/accounting.py::vested. No clock,
// genesis date, account, recipient address or ledger state participates.
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync} from 'node:fs';
import {canonical,requireThat,sha} from './policy.mjs';

const policyFile=new URL('../../economics/policy/tlv.json',import.meta.url);
const maxBytes=16*1024;
// The initializer hashes LF-normalized file bytes. The public economics
// reference independently hashes canonical JSON. Require both known digests.
const filePin='c33ecec1076583f1e7df98e9104c46ed03fb6f0bfdf75066217ae749e68b6628';
const policyPin='d4c2690881d1bbaa43c1bce8d062b7f8ca61620104c141650fdba42ca2ab32c3';
const withheld=()=>({state:'withheld',live:false,source:'Pinned economics proposal unavailable.',grants:[]});

function readProposal(){
  requireThat(lstatSync(policyFile).isFile());
  const fd=openSync(policyFile,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    const info=fstatSync(fd);
    requireThat(info.isFile()&&info.size>0&&info.size<=maxBytes);
    const bytes=Buffer.alloc(info.size+1);
    requireThat(readSync(fd,bytes)===info.size);
    return bytes.subarray(0,info.size);
  }finally{closeSync(fd)}
}

// Accept only this checked-in proposal, including in offline verification tests.
export function previewFromBytes(bytes){
  try{
    requireThat(Buffer.isBuffer(bytes)&&bytes.length<=maxBytes);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).replaceAll('\r\n','\n');
    requireThat(sha(text)===filePin);
    const policy=JSON.parse(text);
    requireThat(sha(canonical(policy))===policyPin);
    const {months,cliff_months:cliffMonths,grants:rules}=policy.vesting;
    requireThat(policy.vesting.cadence==='whole_utc_month_anniversary_clamp_from_origin'&&
      policy.base_unit==='atlv'&&policy.symbol==='TLV'&&months>=cliffMonths&&cliffMonths>0);
    const cap=BigInt(policy.genesis_tlv)*10n**BigInt(policy.decimals);
    const grants=['founder','company'].map(role=>{
      const rule=rules[role],bps=policy.allocations_bps[role];
      requireThat(rule.recipient_role===role&&rule.revocable===false);
      const total=cap*BigInt(bps)/10000n;
      let previous=0n;
      const schedule=Array.from({length:months+1},(_,month)=>{
        // Floor the cumulative share, then subtract adjacent totals. Rounding
        // each monthly increment separately would lose base units.
        const vested=month<cliffMonths?0n:total*BigInt(month)/BigInt(months);
        const row={month,vestedAtlv:String(vested),lockedAtlv:String(total-vested),incrementAtlv:String(vested-previous)};
        previous=vested;
        return row;
      });
      return {role,allocationAtlv:String(total),bps,revocable:rule.revocable,schedule};
    });
    return {state:'preview',live:false,policyId:policy.id,policySha256:policyPin,cliffMonths,months,grants,
      source:'Proposed TLV policy by completed UTC month. No launch date, release, claimable balance or custody is established.'};
  }catch{return withheld()}
}

export function vestingPreview(){
  try{return previewFromBytes(readProposal())}catch{return withheld()}
}
