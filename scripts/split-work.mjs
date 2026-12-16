// Local CPU proof rehearsal only. No daemon, background worker, credentials,
// external pool, submission, issuance or transfer of value.
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync,statSync} from 'node:fs'
import {newJob,checkJob,workInput,meetsTarget,settleRound} from '../apps/site/split/work.mjs'
const usage=[
  'init GENESIS_SHA256 TOTAL_TLV BITS ADDRESS ADDRESS [ADDRESS ...]',
  'search JOB.json ADDRESS FIRST_NONCE ATTEMPTS',
  'collect JOB.json COMMITMENT PROOF.json PROOF.json [...]',
  'audit ROUND.json COMMITMENT WORKER.json',
  'plan ROUND.json COMMITMENT'
].join('\n')
function read(path){
  if(!path||!statSync(path).isFile()||statSync(path).size>150000) throw Error('Expected a small regular file.')
  return readFileSync(path,'utf8')
}
function output(data){process.stdout.write(JSON.stringify(data)+'\n')}
async function run([action,...args]){
  if(action==='init'){
    const [genesis,budget,bits,...addresses]=args
    const {job,commitment}=await newJob(genesis,randomBytes(32).toString('hex'),budget,Number(bits),addresses)
    console.error('Keep this round fingerprint separately:',commitment)
    return output(job)
  }
  if(action==='search'&&args.length===4){
    const [file,address,start,n]=args
    const job=JSON.parse(read(file)),commitment=await checkJob(job)
    const first=Number(start),count=Number(n)
    if(!job.addresses.includes(address)||!Number.isSafeInteger(first)||first<0||!Number.isSafeInteger(count)
      ||count<1||count>1000000||!Number.isSafeInteger(first+count)) throw Error('Check worker, first nonce and 1–1,000,000 attempts.')
    const nonces=[]
    for(let i=first;i<first+count;i++){
      const hash=createHash('sha256').update(workInput(commitment,address,i)).digest('hex')
      if(meetsTarget(hash,job.bits)) nonces.push(i)
      if(nonces.length>4096) throw Error('Use fewer attempts or a higher difficulty.')
    }
    return output({commitment,address,nonces})
  }
  if(action==='collect'&&args.length>=4&&args.length<=10){
    const [file,pin,...inputs]=args
    const job=JSON.parse(read(file)),commitment=await checkJob(job)
    if(pin!==commitment||inputs.length!==job.addresses.length) throw Error('Check round and submit one report per worker.')
    const proofs=job.addresses.map(()=>null)
    for(const input of inputs){
      const report=JSON.parse(read(input)),idx=job.addresses.indexOf(report.address)
      if(idx<0||proofs[idx]!==null||report.commitment!==commitment||!Array.isArray(report.nonces)) throw Error('Duplicate, missing or unrelated worker.')
      proofs[idx]=report.nonces
    }
    const round={job,proofs}
    await settleRound(JSON.stringify(round),pin)
    return output(round)
  }
  if(action==='audit'&&args.length===3){
    const {commitment,inclusion,planHash}=await settleRound(read(args[0]),args[1],read(args[2]))
    return output({commitment,inclusion,planHash})
  }
  if(action==='plan'&&args.length===2){
    const result=await settleRound(read(args[0]),args[1])
    if(process.env.TALVA_GENESIS!==result.genesis) throw Error('Verify TALVA_GENESIS for this round.')
    console.error('Verified proofs:',result.count,'| plan SHA-256:',result.planHash)
    return output(result.plan)
  }
  throw Error(usage)
}
run(process.argv.slice(2)).catch(err=>{console.error(err.message);process.exitCode=1})
