// Disposable loopback execution only. Plans cannot supply code, contract, RPC or signer.
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Interface} from 'ethers';
import {
  Devnet,NETWORK,address,decodeAddress,devKey,formatTLV,handle,integer,signDev,txId
} from '../../packages/sdk/index.ts';
import {buildConsumer} from './artifacts.mjs';

const MAX_FEE='5000000', GRANT=100n*10n**18n;
const MAX_PLAN=GRANT-100000n-2n*BigInt(MAX_FEE); // registration + deployment + payout
const journal=fileURLToPath(new URL('../../.local/split-pay/',import.meta.url));
const digest=/^[0-9a-f]{64}$/, contractAddress=/^0x[0-9a-f]{40}$/;
const check=(ok,why)=>{if(!ok) throw Error(why)};

function readText(path,limit=4096){
  const stat=lstatSync(path);
  check(stat.isFile()&&stat.size<=limit,'Expected a regular file of at most '+limit+' bytes');
  return readFileSync(path,'utf8');
}

// Rebuild canonical JSON and compare it with the entire file, including order,
// so neither an extra property nor a duplicate JSON key can hide a second value.
export function parseSplit(text){
  check(typeof text==='string'&&Buffer.byteLength(text)<=4096,'Invalid split length');
  const input=text.replace(/\r?\n$/,'');
  const {recipients}=JSON.parse(input);
  check(Array.isArray(recipients)&&recipients.length>=2&&recipients.length<=8,'Need 2–8 recipients');
  const seen=new Set();
  let total=0n;
  const shares=recipients.map(({address,atlv})=>{
    const to=handle(decodeAddress(address));
    check(!seen.has(to)&&BigInt(to)>0xffffn,'Duplicate or reserved recipient');
    seen.add(to);
    const amount=BigInt(integer(atlv,256));
    check(amount>0n,'Empty share');
    total+=amount;
    return {address,atlv};
  });
  const plan={format:'talva-split/1',network:NETWORK,recipients:shares,
    totalAtlv:integer(String(total),256),maxFeeAtlv:MAX_FEE};
  check(total<=MAX_PLAN,'Split exceeds disposable grant after fee ceilings');
  check(JSON.stringify(plan)===input,'Use the original compact Split Pay export with exact totals and fee ceiling');
  return plan;
}

function terms(plan,payer){
  const targets=plan.recipients.map(row=>handle(decodeAddress(row.address)));
  check(!targets.includes(handle(payer)),'Sender cannot be a recipient');
  return [targets,plan.recipients.map(row=>row.atlv)];
}

export function splitOperation(plan,contract,payer,abi){
  check(contractAddress.test(contract),'Invalid SplitPay contract address');
  const data=abi.encodeFunctionData('split',terms(plan,payer)).slice(2);
  return {kind:'evm-call',to:contract,value:plan.totalAtlv,data,gasLimit:MAX_FEE,maxFeePerGas:'1',priorityFeePerGas:'0'};
}

export function verifySplit(plan,abi,record,receipt,after){
  const {sender,contract,id,before}=record;
  check(digest.test(id)&&receipt.txId===id&&receipt.kind==='evm-call'&&receipt.status==='success'&&
    receipt.sender===sender&&receipt.payer===sender&&receipt.to===contract&&receipt.value===plan.totalAtlv,
    'Missing, reverted or mismatched split receipt');
  const fee=BigInt(integer(receipt.fee));
  check(fee>0n&&fee<=BigInt(MAX_FEE)&&receipt.gasUsed===receipt.fee,'Unexpected fee at 1 atlv/gas');
  const [targets,amounts]=terms(plan,sender);
  const events=targets.map((to,i)=>['Share',[handle(sender),to,amounts[i]]]);
  events.push(['Split',[handle(sender),plan.totalAtlv,targets.length]]);
  check(receipt.logs?.length===events.length,'Unexpected event count');
  for(const [i,[name,args]] of events.entries()){
    const log=receipt.logs[i];
    const expected=abi.encodeEventLog(abi.getEvent(name),args);
    check(log.address===contract&&log.data===expected.data&&
      JSON.stringify(log.topics)===JSON.stringify(expected.topics),'Incorrect '+name+' event');
  }
  check(BigInt(after.nonce)===BigInt(before.nonce)+1n,'Sender nonce did not advance exactly once');
  check(BigInt(before.balance)-BigInt(after.balance)===BigInt(plan.totalAtlv)+fee,'Unexpected sender debit');
  check(after.credits.length===amounts.length&&before.credits.length===amounts.length&&
    amounts.every((v,i)=>BigInt(after.credits[i])-BigInt(before.credits[i])===BigInt(v)),
    'Recipient balance changed outside this split or did not reconcile');
  return {status:'observed',txId:id,contract,height:receipt.height,sender:address(sender),
    principalTLV:formatTLV(plan.totalAtlv),feeAtlv:receipt.fee,feeTLV:formatTLV(receipt.fee),
    senderDebitAtlv:String(BigInt(plan.totalAtlv)+fee),recipients:plan.recipients};
}

// One local claim per distribution on this genesis, even if the rows are reordered.
// The journal contains public observations, never a secret or a rebroadcastable wire.
export function splitKey(genesis,plan){
  check(digest.test(genesis),'Set TALVA_GENESIS to the trusted hash from a fresh disposable devnet');
  const rows=plan.recipients.map(({address,atlv})=>address+':'+atlv).sort();
  return createHash('sha256').update(JSON.stringify([genesis,rows])).digest('hex');
}

export function reserveSplit(path,record,roundPath){
  try{
    const flags={flag:'wx',mode:0o600,flush:true};
    // A commitment binds the job but not the final set of shares. Reserve it
    // too. If either exclusive write fails, never submit or remove the lock.
    if(roundPath) writeFileSync(roundPath,JSON.stringify(record),flags);
    writeFileSync(path,JSON.stringify(record),flags);
  }catch(e){
    if(e.code==='EEXIST') throw Error('Split already recorded. Check --status before considering any other payment.');
    throw e;
  }
}

export async function verifiedRound(text,commitment,genesis){
  const {settleRound}=await import('../../apps/site/split/work.mjs');
  const result=await settleRound(text,commitment);
  check(result.genesis===genesis,'Work round belongs to a different devnet');
  return {text:JSON.stringify(result.plan),round:{
    commitment:result.commitment,count:result.count,planHash:result.planHash
  }};
}

export async function snapshot(client,plan,sender,contract,runtime){
  const account=await client.account(sender);
  const deployed=await client.get('/v1/contracts/'+contract);
  check(deployed.code==='0x'+runtime&&deployed.balance==='0','Expected the exact empty SplitPay runtime');
  const credits=[];
  for(const row of plan.recipients){
    const recipient=await client.account(decodeAddress(row.address));
    credits.push(recipient.balance);
  }
  return {nonce:account.nonce,balance:account.balance,credits};
}

export async function inspect(client,plan,artifact,record,receipt){
  check(record.planKey===splitKey(client.genesis,plan),'Different plan in local journal');
  const {contract,sender,id}=record;
  check(digest.test(id)&&digest.test(sender)&&contractAddress.test(contract),'Invalid journal');
  const observed=receipt??await client.wait(id);
  if(observed.status==='reverted') throw Error('Split reverted. Check the fee and receipt for '+id);
  const after=await snapshot(client,plan,sender,contract,artifact.runtime);
  await client.status();
  return verifySplit(plan,new Interface(artifact.abi),record,observed,after);
}

// All keys are fresh test keys generated for this one process. No vault input.
export async function runSplit({genesis,rpc,mode,text,contract,commitment}){
  check(typeof genesis==='string'&&digest.test(genesis),'Provide a trusted devnet TALVA_GENESIS');
  check(['--demo','--plan','--status','--round','--status-round'].includes(mode),'Unknown mode');
  const status=mode==='--status'||mode==='--status-round';
  check(contract===undefined||(!status&&contractAddress.test(contract)),'Invalid contract');
  const work=mode==='--round'||mode==='--status-round'?await verifiedRound(text,commitment,genesis):null;
  const round=work?.round;
  const roundPath=round&&join(journal,'round-'+round.commitment+'.json');
  const demo=mode==='--demo'?[devKey(),devKey(),devKey()]:[];
  const plan=parseSplit(demo.length?JSON.stringify({
    format:'talva-split/1',network:NETWORK,
    recipients:demo.map((key,i)=>({address:address(key.id),atlv:String(BigInt(i+1)*10n**17n)})),
    totalAtlv:'600000000000000000',maxFeeAtlv:MAX_FEE
  }):work?.text??text);
  const planKey=splitKey(genesis,plan);
  const path=join(journal,planKey+'.json');
  const artifact=buildConsumer().SplitPay;
  if(status){
    const record=JSON.parse(readText(roundPath??path));
    const original=parseSplit(record.text);
    check(splitKey(genesis,original)===planKey,'Incorrect journal');
    if(round) check(record.round?.commitment===round.commitment&&record.round.planHash===round.planHash,
      'Work distribution differs from the recorded round');
    return inspect(await Devnet.connect(rpc,genesis),original,artifact,record);
  }
  mkdirSync(journal,{recursive:true,mode:0o700});
  check(lstatSync(journal).isDirectory(),'Expected a local journal directory');
  check(!roundPath||!existsSync(roundPath),'Round already recorded. Use --status-round with the original round.');
  check(!existsSync(path),'Split already recorded. Use --status with the original plan.');
  const client=await Devnet.connect(rpc,genesis);
  const setup=[];
  async function prepare(key,operation){
    const r=await client.sendDev(key,operation);
    check(r.status==='success','Setup failed. Check receipt '+r.txId);
    setup.push({kind:r.kind,txId:r.txId,feeAtlv:r.fee});
    return r;
  }
  if(demo.length){
    for(const key of demo) await prepare(key,{kind:'register'});
  }else{
    for(const row of plan.recipients) await client.account(decodeAddress(row.address));
  }
  const sender=devKey();
  if(contract){
    const existing=await client.get('/v1/contracts/'+contract);
    check(existing.code==='0x'+artifact.runtime&&existing.balance==='0','Unrecognized SplitPay deployment');
  }
  await prepare(sender,{kind:'register'});
  if(!contract){
    const creation=await prepare(sender,{kind:'evm-create',data:artifact.bytecode});
    check(contractAddress.test(creation.contractAddress),'No SplitPay contract address');
    contract=creation.contractAddress;
  }
  const before=await snapshot(client,plan,sender.id,contract,artifact.runtime);
  check(BigInt(before.balance)>=BigInt(plan.totalAtlv)+BigInt(MAX_FEE),'Insufficient TLV after setup');
  const operation=splitOperation(plan,contract,sender.id,new Interface(artifact.abi));
  const body=await client.prepare(sender.id,operation);
  check(JSON.parse(body)[10]===before.nonce,'Sender nonce changed during review');
  const wire=signDev(sender,body);
  const record={planKey,text:JSON.stringify(plan),id:txId(wire),sender:sender.id,contract,before,round};
  reserveSplit(path,record,roundPath);
  try{
    const receipt=await client.submit(wire);
    const payment=await inspect(client,plan,artifact,record,receipt);
    return {network:NETWORK,genesis,profile:'Disposable test sender, one local node',planKey,plan,round,setup,payment};
  }catch(e){
    throw Error('Do not retry. Check split receipt '+record.id+'. '+e.message);
  }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,...args]=process.argv.slice(2);
    const usage='Use --demo, --plan FILE, --status FILE, --round FILE COMMITMENT or --status-round FILE COMMITMENT. Optional --contract 0x… for new splits only.';
    check(['--demo','--plan','--status','--round','--status-round'].includes(mode),usage);
    const file=mode==='--demo'?undefined:args.shift();
    const work=mode==='--round'||mode==='--status-round';
    const commitment=work?args.shift():undefined;
    check((mode==='--demo'||file)&&(!work||commitment)&&(!args.length||
      !mode.startsWith('--status')&&args.length===2&&args[0]==='--contract'),usage);
    const result=await runSplit({mode,text:file&&readText(file,work?150000:4096),contract:args[1],commitment,
      genesis:process.env.TALVA_GENESIS,rpc:process.env.TALVA_RPC});
    console.log(JSON.stringify(result,null,2));
  }catch(e){
    console.error('Split Pay: '+(e instanceof SyntaxError?'Invalid JSON':e.message));
    process.exitCode=1;
  }
}
