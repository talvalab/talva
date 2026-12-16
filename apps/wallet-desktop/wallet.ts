// No imported secrets, JS password prompts, shell, environment-specified signer or long-lived unlock.
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {Devnet,address,decodeAddress,formatTLV,parseTLV,txId,verifyEnvelope,type Operation} from '../../packages/sdk/index.ts';
const args=process.argv.slice(2);
const dialog=args[0]==='--dialog';
if(dialog){
  if(process.platform!=='win32')throw Error('Native dialogs require Windows');
  args.shift();
}
if(args[0]==='--ka')args.shift(); // Accepted for old launchers; prompts are English.
const [cmd,file,target,amount]=args;
function check(x:unknown,why='invalid arguments'):asserts x{if(!x)throw Error(why)}
function invoke(...argv:string[]){
  const name='talva-wallet'+(process.platform==='win32'?'.exe':'');
  const r=spawnSync(join(import.meta.dirname,'.build',name),dialog?['--dialog',...argv]:argv,{
    stdio:[dialog?'ignore':'inherit','pipe','inherit'],encoding:'utf8',shell:false,windowsHide:dialog,maxBuffer:32768});
  check(!r.error&&r.status===0,'native command failed; verify installation or cancellation');
  return r.stdout;
}
function print(value:unknown){console.log(JSON.stringify(value,null,2))}
function inspect(){
  const [id,addr]=invoke('inspect',file).trim().split(/\r?\n/);
  check(address(id)===addr);return id;
}
async function main(){
  console.error('TALVA • Local development only • RPC responses are not light-client verified');
  if(!cmd||cmd==='help'){
    console.log(`node wallet.ts COMMAND
create FILE | backup FILE NEW | recover BACKUP NEW | receive FILE | qr FILE
status | validators | receipt ID | account FILE | history FILE
register FILE | transfer FILE ADDRESS TLV
delegate FILE VALIDATOR_ID TLV | undelegate FILE VALIDATOR_ID TLV | claim FILE | withdraw FILE`);return;
  }
  if(['create','backup','recover'].includes(cmd)){
    check(args.length===(cmd==='create'?2:3));console.log(invoke(...args).trim());return;
  }
  if(cmd==='receive'||cmd==='qr'){
    check(args.length===2);const addr=address(inspect());console.log(addr);
    if(cmd==='qr'){
      const {default:qrcode}=await import('qrcode-generator');
      const q=qrcode(0,'M');q.addData(addr);q.make();
      const size=q.getModuleCount();
      for(let y=-4;y<size+4;y++){
        let line='';
        for(let x=-4;x<size+4;x++)line+=y>=0&&x>=0&&x<size&&y<size&&q.isDark(y,x)?'  ':'██';
        console.log(line);
      }
    }return;
  }
  if(cmd==='token')throw Error('Token signing disabled until independently verified asset identity is available');
  const pin=process.env.TALVA_GENESIS;
  if(cmd!=='status')check(pin&&/^[0-9a-f]{64}$/.test(pin),'set TALVA_GENESIS to the hash printed by your local genesis ceremony');
  const c=await Devnet.connect(process.env.TALVA_RPC,pin);
  if(cmd==='status'){print(await c.status());return}
  if(cmd==='validators'){print(await c.get('/v1/validators'));return}
  if(cmd==='receipt'){check(args.length===2);print(await c.wait(file));return}
  const counts:Record<string,number>={account:2,history:2,register:2,transfer:4,delegate:4,undelegate:4,withdraw:2,claim:2};
  check(Object.hasOwn(counts,cmd)&&counts[cmd]===args.length);
  const id=inspect();
  if(cmd==='account'){
    const a=await c.account(id);
    print({address:address(id),tlv:formatTLV(a.balance),nonce:a.nonce,delegations:a.delegations,
      pending:a.pending,release:a.release,rewards:a.rewards});return;
  }
  if(cmd==='history'){
    const all=await c.get('/v1/receipts');
    print(Object.values(all).filter((r:any)=>r.sender===id||r.to===id));return;
  }
  let op:Operation;
  switch(cmd){
    case 'transfer':op={kind:cmd,to:decodeAddress(target),value:parseTLV(amount)};break;
    case 'delegate':case 'undelegate':
      check((await c.get('/v1/validators')).some((v:any)=>v.id===target),'unknown validator');
      op={kind:cmd,to:target,value:parseTLV(amount)};break;
    case 'claim':case 'withdraw':case 'register':op={kind:cmd};break;
    default:throw Error('unsupported action');
  }
  const body=await c.prepare(id,op);
  const wire=invoke('approve',file,c.genesis,body);
  check(JSON.stringify(verifyEnvelope(wire))===body,'unexpected signing response');
  console.error('Transaction ID (check receipt before any retry): '+txId(wire));
  const result=await c.submit(wire);
  print(result);check(result.status==='success','transaction reverted');
}
main().catch(e=>{console.error(JSON.stringify(String(e.message)));process.exitCode=1});
