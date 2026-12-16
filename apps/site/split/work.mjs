import {NETWORK,amount,format,MAX_PLAN,digest,makePlan,verifyAddresses} from './model.mjs'

// The off-chain commitment records a budget without reserving funds or
// authenticating a sponsor. No scheduled hashing or remote miners.
function requireValue(ok,message){if(!ok) throw Error(message)}
const HASH=/^[0-9a-f]{64}$/
export async function checkJob(job){
  const {format:version,network,genesis,round,totalAtlv,bits,addresses}=job
  requireValue(version==='talva-work/1'&&network===NETWORK&&[genesis,round].every(x=>
    typeof x==='string'&&HASH.test(x)),'Wrong round, network or genesis.')
  requireValue(Number.isSafeInteger(bits)&&bits>=8&&bits<=24,'Round difficulty must be 8–24 bits.')
  requireValue(typeof totalAtlv==='string'&&/^[1-9]\d{0,19}$/.test(totalAtlv)&&
    BigInt(totalAtlv)<=MAX_PLAN,'Invalid development reward budget.')
  requireValue(Array.isArray(addresses),'Missing roster.')
  await verifyAddresses(addresses)
  return digest(JSON.stringify(['TALVA/work-budget/1',network,genesis,round,totalAtlv,bits,addresses]))
}
export async function newJob(genesis,round,budget,bits,addresses){
  const job={format:'talva-work/1',network:NETWORK,genesis,round,totalAtlv:String(amount(budget)),bits,addresses}
  return {job,commitment:await checkJob(job)}
}
export const workInput=(commitment,address,nonce)=>JSON.stringify(['TALVA/share/1',commitment,address,nonce])
export function meetsTarget(hex,bits){
  return parseInt(hex.slice(0,6),16)<2**(24-bits)
}
// The miner retains an independent copy of their search output. Compare
// nonces, since an unchanged subtotal can still hide a substituted proof.
async function checkInclusion(text,job,commitment,proofs){
  requireValue(typeof text==='string'&&text.length<=150000,'Worker report too large.')
  const {commitment:original,address,nonces}=JSON.parse(text)
  const i=job.addresses.indexOf(address)
  requireValue(original===commitment&&i>=0,'Worker report belongs to a different job or address.')
  requireValue(Array.isArray(nonces)&&nonces.length>0&&nonces.length<=4096&&
    new Set(nonces).size===nonces.length&&nonces.every(n=>Number.isSafeInteger(n)&&n>=0),
    'Choose an original report with 1–4096 distinct shares.')
  const report={commitment,address,nonces}
  requireValue(text.replace(/\r?\n$/,'')===JSON.stringify(report),'Use the original worker report.')
  const accepted=new Set(proofs[i])
  const missing=nonces.filter(n=>!accepted.has(n))
  if(missing.length){
    const hash=await digest(workInput(commitment,address,missing[0]))
    requireValue(meetsTarget(hash,job.bits),'Invalid proof in the supplied worker report.')
    throw Error('A valid share is missing for '+address+' at nonce '+missing[0]+'. Check the submitted round.')
  }
  return {address,matched:nonces.length,accepted:accepted.size}
}
export async function settleRound(text,pin,workerReport){
  requireValue(typeof text==='string'&&text.length<=150000,'Work file too large.')
  const {job,proofs}=JSON.parse(text)
  const commitment=await checkJob(job)
  const {format:version,network,genesis,round,totalAtlv,bits,addresses}=job
  const canonical={job:{format:version,network,genesis,round,totalAtlv,bits,addresses},proofs}
  requireValue(text.replace(/\r?\n$/,'')===JSON.stringify(canonical),'Use the original, unmodified round file.')
  requireValue(typeof pin==='string'&&HASH.test(pin)&&pin===commitment,'Verify the original round fingerprint separately.')
  requireValue(Array.isArray(proofs)&&proofs.length===job.addresses.length,'Supply one proof list per worker.')
  const count=proofs.reduce((n,list)=>{
    requireValue(Array.isArray(list)&&new Set(list).size===list.length,'Duplicate work proof or invalid list.')
    return n+list.length
  },0)
  requireValue(count>0&&count<=4096,'A rehearsal accepts 1–4096 work proofs.')
  for(const [i,list] of proofs.entries()){
    for(let start=0;start<list.length;start+=64){
      await Promise.all(list.slice(start,start+64).map(async nonce=>{
        requireValue(Number.isSafeInteger(nonce)&&nonce>=0,'Invalid work nonce.')
        const hash=await digest(workInput(commitment,job.addresses[i],nonce))
        requireValue(meetsTarget(hash,job.bits),'A proof misses this round’s difficulty.')
      }))
    }
  }
  const inclusion=workerReport===undefined?null:await checkInclusion(workerReport,job,commitment,proofs)
  const rows=job.addresses.map((address,i)=>({address,value:String(proofs[i].length)})).filter(x=>x.value!=='0')
  requireValue(rows.length>=2,'Split Pay requires at least two workers with accepted shares.')
  const budget=format(job.totalAtlv)
  const plan=await makePlan('work',budget,rows)
  return {commitment,genesis:job.genesis,rows,budget,plan,count,inclusion,planHash:await digest(JSON.stringify(plan))}
}
