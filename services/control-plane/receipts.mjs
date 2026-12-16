// Called only for the authenticated receipts view after the fleet check.
// The full, size-limited index is ephemeral and never cached or returned.
import {readAppStatus,readReceiptIndex} from './analytics.mjs';
import {amount} from './ledger.mjs';
import {dimensioned,feeReview,notOlder} from './network.mjs';
import {hex,object,requireThat} from './policy.mjs';

const cap=10n**27n, windowSize=32, maximum=100;
const identifier=x=>hex(x)&&x!=='0'.repeat(64);
const height=x=>Number.isSafeInteger(x)&&x>0;
const atlv=x=>amount(x)&&BigInt(x)<=cap;
const contract=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/.test(x);

function project(id,r,last){
  requireThat(identifier(id)&&object(r)&&r.txId===id&&identifier(r.sender)&&
    height(r.height)&&r.height<=last&&atlv(r.fee)&&r.fee!=='0'&&atlv(r.value));
  const {sender,to,value,fee,status,kind,height:block}=r;
  requireThat(status==='success'||(status==='reverted'&&(kind==='evm-call'||kind==='evm-create')));
  switch(kind){
    case 'transfer': case 'delegate': case 'undelegate':
      requireThat(identifier(to)&&value!=='0');break;
    case 'register': case 'claim': case 'withdraw':
      requireThat(to===''&&value==='0');break;
    case 'evm-create':
      requireThat(to==='');break;
    case 'evm-call':
      requireThat(contract(to));break;
    default:
      requireThat(false);
  }
  // Value on a reverted call is the attempted amount, never settled volume.
  return {id,sender,to,value,fee,status,kind,height:block};
}

export async function receiptWindow(chainId,rpcPort,expectedGenesis,seenHead=null){
  try{
    requireThat(chainId==='talva-devnet-1'&&identifier(expectedGenesis));
    requireThat(seenHead===null||(height(seenHead.height)&&identifier(seenHead.stateRoot)));
    const signal=AbortSignal.timeout(1800);
    async function snapshot(){
      const status=dimensioned(await readAppStatus(rpcPort,signal),chainId);
      requireThat(status.genesis===expectedGenesis&&identifier(status.stateRoot)&&
        BigInt(status.supply)+BigInt(status.burned)===cap&&notOlder(status,seenHead));
      return status;
    }
    const start=await snapshot();
    const index=await readReceiptIndex(rpcPort,signal);
    const end=await snapshot();
    requireThat(start.height===end.height&&start.stateRoot===end.stateRoot&&
      feeReview(start,index).matches&&feeReview(end,index).matches);

    const fromHeight=Math.max(1,end.height-windowSize+1),counts=new Map(),rows=[];
    for(const [id,r] of Object.entries(index)){
      const row=project(id,r,end.height);
      const count=(counts.get(row.height)??0)+1;
      requireThat(count<=16);
      counts.set(row.height,count);
      if(row.height>=fromHeight&&(row.kind==='transfer'||row.status==='reverted'))rows.push(row);
    }
    // The receipt index does not carry transaction positions within a block.
    rows.sort((a,b)=>b.height-a.height||(a.id<b.id?-1:a.id>b.id?1:0));
    return {state:'observed',source:'Local fee-reconciled receipt index. Reverted amounts are attempts. Within a block, sorted by ID.',
      independentlyVerified:false,height:end.height,fromHeight,total:rows.length,truncated:rows.length>maximum,
      rows:rows.slice(0,maximum)};
  }catch{
    return {state:'withheld',source:'A consistent fee-reconciled local receipt window is unavailable.',
      independentlyVerified:false,rows:[]};
  }
}
