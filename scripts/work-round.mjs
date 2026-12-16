// One bounded CPU rehearsal per local genesis. No keys, wires or account files as input.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Devnet,NETWORK,address,decodeAddress,devKey} from '../packages/sdk/index.ts';
import {newJob,settleRound} from '../apps/site/split/work.mjs';
import {runSplit} from '../contracts/consumer/split.mjs';

const local=fileURLToPath(new URL('../.local/',import.meta.url));
const tool=fileURLToPath(new URL('./split-work.mjs',import.meta.url));
const workspaces=join(local,'work-round');
const sha=/^[0-9a-f]{64}$/;
const attempts=7500,bits=8,budget='9',workers=3;
function requireThat(value,why){if(!value)throw Error(why)}

export function options(args,env){
  const [mode]=args,genesis=env.TALVA_GENESIS;
  requireThat(args.length===1&&['--disposable','--status'].includes(mode),
    'Choose --disposable for one fresh test round or --status for read-only verification.');
  requireThat(sha.test(genesis??''),'Set TALVA_GENESIS to the trusted digest from your fresh local initializer.');
  const rpc=env.TALVA_RPC;
  const port=/^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(rpc??'');
  requireThat(rpc===undefined||port,'Expected an explicit first loopback RPC.');
  const raw=env.TALVA_DEVNET_OFFSET??String(port?Number(port[1])-18545:0);
  requireThat(/^(0|[1-9][0-9]{0,4})$/.test(raw)&&Number(raw)<=30000,'Invalid devnet port offset.');
  const urls=[18545,18555,18565,18575].map(n=>'http://127.0.0.1:'+(n+Number(raw)));
  requireThat(rpc===undefined||rpc===urls[0],'First RPC and offset disagree.');
  return {genesis,urls,status:mode==='--status'};
}

// The exclusive directory survives interrupted setup, payout and receipt observation.
// A repeat is never converted into a fresh job, even if the first run stopped early.
export function claim(base,genesis){
  requireThat(sha.test(genesis),'Invalid genesis');
  mkdirSync(base,{recursive:true,mode:0o700});
  requireThat(lstatSync(base).isDirectory(),'Expected a local work directory.');
  try{mkdirSync(join(base,genesis),{mode:0o700})}
  catch(e){
    if(e.code==='EEXIST')throw Error('This genesis already has a work round. Use --status. Do not reset the journal.');
    throw e;
  }
}
function write(path,data){
  writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600,flush:true});
}
function read(path){
  const stat=lstatSync(path);
  requireThat(stat.isFile()&&stat.size<=150000,'Expected a bounded, regular round artifact.');
  const text=readFileSync(path,'utf8');
  const data=JSON.parse(text);
  requireThat(text===JSON.stringify(data)+'\n','Use the original compact JSON artifacts.');
  return data;
}
function runTool(...args){
  // Use only fixed local commands, fixed limits and generated public addresses.
  return JSON.parse(execFileSync(process.execPath,[tool,...args],{
    encoding:'utf8',timeout:30000,maxBuffer:150000,windowsHide:true
  }));
}

export async function audit(genesis,commitment,round,reports){
  const {job,proofs}=round;
  requireThat(job.genesis===genesis&&job.bits===bits&&job.totalAtlv==='9000000000000000000'&&
    job.addresses.length===workers&&reports.length===workers,'Wrong network, terms or worker count.');
  const text=JSON.stringify(round);
  const result=await settleRound(text,commitment);
  const checked=[];
  for(const [i,report] of reports.entries()){
    requireThat(report.address===job.addresses[i]&&report.nonces.every((n,j)=>n<attempts&&(!j||n>report.nonces[j-1])),
      'Unexpected worker or nonce range.');
    const {inclusion,planHash}=await settleRound(text,commitment,JSON.stringify(report));
    requireThat(planHash===result.planHash&&inclusion.matched===inclusion.accepted&&
      JSON.stringify(report.nonces)===JSON.stringify(proofs[i]),'Worker report does not cover the exact submission.');
    checked.push(inclusion);
  }
  return {text,checked,plan:result.plan,planHash:result.planHash};
}

async function prepare(dir,genesis,client){
  const keys=Array.from({length:workers},()=>devKey());
  const {job,commitment}=await newJob(genesis,randomBytes(32).toString('hex'),budget,bits,keys.map(k=>address(k.id)));
  const jobFile=join(dir,'job.json');
  write(jobFile,job);
  console.error('Keep this job fingerprint separately',commitment);
  const files=job.addresses.map((a,i)=>{
    const file=join(dir,'worker-'+(i+1)+'.json');
    write(file,runTool('search',jobFile,a,'0',String(attempts)));
    return file;
  });
  const round=runTool('collect',jobFile,commitment,...files);
  const {planHash}=await audit(genesis,commitment,round,files.map(read));
  write(join(dir,'round.json'),round);
  const registrationIds=[];
  for(const key of keys){
    const receipt=await client.sendDev(key,{kind:'register'});
    requireThat(receipt.status==='success','Worker registration failed.');
    registrationIds.push(receipt.txId);
  }
  write(join(dir,'manifest.json'),{commitment,planHash,registrationIds});
}

async function confirm(nodes,payment,registrationIds){
  const snapshots=await Promise.all(nodes.map(async node=>{
    const receipt=await node.wait(payment.txId);
    const sender=await node.account(decodeAddress(payment.sender));
    const contract=await node.get('/v1/contracts/'+payment.contract);
    const credits=[];
    for(const [i,row] of payment.recipients.entries()){
      const account=await node.account(decodeAddress(row.address));
      const registration=await node.wait(registrationIds[i]);
      requireThat(registration.sender===account.id&&registration.kind==='register'&&registration.status==='success',
        'Worker registration differs from the recorded job.');
      requireThat(BigInt(account.balance)+BigInt(registration.fee)===100n*10n**18n+BigInt(row.atlv),
        'Worker credit no longer reconciles with the grant and payout.');
      credits.push({account,registration});
    }
    return {receipt,sender,contract,credits};
  }));
  for(const copy of snapshots.slice(1))assert.deepEqual(copy,snapshots[0],'Local validators disagree.');
  requireThat(snapshots[0].receipt.status==='success'&&snapshots[0].receipt.fee===payment.feeAtlv,
    'Incorrect payout receipt.');
  return snapshots[0].credits.map(({registration:r})=>({txId:r.txId,feeAtlv:r.fee}));
}

async function main({genesis,urls,status}){
  const dir=join(workspaces,genesis);
  if(!status)mkdirSync(local,{recursive:true,mode:0o700});
  requireThat(lstatSync(local).isDirectory(),'Expected the local data directory.');
  if(status)requireThat(lstatSync(workspaces).isDirectory()&&lstatSync(dir).isDirectory(),'Missing work directory.');
  const nodes=await Promise.all(urls.map(url=>Devnet.connect(url,genesis)));
  if(!status){
    claim(workspaces,genesis);
    await prepare(dir,genesis,nodes[0]);
  }
  const {commitment,planHash,registrationIds}=read(join(dir,'manifest.json'));
  requireThat(Array.isArray(registrationIds)&&registrationIds.length===workers&&registrationIds.every(x=>sha.test(x)),
    'Invalid worker registrations.');
  const round=read(join(dir,'round.json'));
  assert.deepEqual(round.job,read(join(dir,'job.json')),'The job differs from the recorded round.');
  const reports=Array.from({length:workers},(_,i)=>read(join(dir,'worker-'+(i+1)+'.json')));
  const verified=await audit(genesis,commitment,round,reports);
  requireThat(verified.planHash===planHash,'The audited plan differs from the saved plan.');
  const result=await runSplit({genesis,rpc:urls[0],mode:status?'--status-round':'--round',text:verified.text,commitment});
  const payment=status?result:result.payment;
  assert.deepEqual(payment.recipients,verified.plan.recipients,'Recorded recipients differ from the work allocation.');
  requireThat(payment.principalTLV===budget,'Unexpected payout amount.');
  const registrations=await confirm(nodes,payment,registrationIds);
  const report={network:NETWORK,genesis,commitment,planHash,attemptsPerWorker:attempts,bits,
    checked:verified.checked,verifiedNodes:nodes.length,registrations,payment};
  if(!status)write(join(dir,'observed.json'),{...report,senderSetup:result.setup});
  return report;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const settings=options(process.argv.slice(2),process.env);
    console.log(JSON.stringify(await main(settings),null,2));
  }catch(e){
    console.error('Work round:',e.message);
    console.error('An incomplete or missing observation does not confirm a payout. Keep the journals and use --status. Never resubmit on timeout.');
    process.exitCode=1;
  }
}
