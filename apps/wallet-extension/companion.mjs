// A foreground, one-account session. No vault path, genesis, executable or RPC
// parameter is ever accepted from the browser. Never bind on a public interface.
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Devnet,address,decodeAddress,parseTLV,formatTLV,txId,verifyEnvelope} from '../../packages/sdk/index.ts';
import {mac,endpoint} from './auth.mjs';
import {pendingJournal} from './journal.mjs';

function check(ok){if(!ok)throw Error('Invalid request')}
const random=()=>randomBytes(16).toString('hex');
const rpc='http://127.0.0.1:18545';
const fee=100000n;
export function transfer(to,amount,id,balance){
  const recipient=decodeAddress(to);
  const value=parseTLV(amount);
  check(recipient!==id&&BigInt(value)>0n&&BigInt(value)+fee<=BigInt(balance));
  return {kind:'transfer',to:recipient,value};
}

export function wallet({id,client,approve,now=Date.now,journal}){
  let pending=journal?.read()??null, recovering=false;
  let lastBalance, current=pending?{state:'unknown',hash:pending.hash}:{state:'idle'}, ticket='', expires=0;
  async function confirm(r,record){
    // Native transfers commit successfully or have no receipt. Only EVM calls can revert.
    check(r.txId===record.hash&&r.to===record.to&&r.value===record.value&&r.sender===id&&
      r.kind==='transfer'&&r.status==='success'&&r.payer===id&&r.gasUsed===record.gas&&r.fee===record.gas);
    const head=await client.status(); // re-pin after the receipt, including on restart
    check(head.genesis===record.genesis&&Number.isSafeInteger(head.height)&&
      Number.isSafeInteger(r.height)&&r.height>0&&r.height<=head.height&&BigInt(r.height)<=BigInt(record.expiry));
    journal?.clear(record);
    pending=null;
    current={state:r.status,hash:record.hash};
    return head.height;
  }
  async function send(op,deadline){
    try{
      const body=await client.prepare(id,op);
      check(now()<deadline);
      const wire=approve(client.genesis,body);
      const signed=verifyEnvelope(wire);
      check(now()<deadline&&JSON.stringify(signed)===body&&signed[4]===client.genesis&&
        signed[5]==='transfer'&&signed[6]===id&&signed[12]===op.to&&signed[13]===op.value&&
        signed[15]===String(fee)&&signed[16]==='1'&&signed[17]==='0'&&signed[18]==='');
      // Devnet native transfer: intrinsic gas only, one atlv per gas.
      const gas=String(21000+4*Buffer.byteLength(wire));
      check(BigInt(gas)<=fee);
      const hash=txId(wire);
      current={state:'submitting',hash};
      const record={genesis:client.genesis,account:id,hash,to:op.to,value:op.value,expiry:signed[11],gas};
      journal?.write(record);
      pending=record;
      console.error('Transaction ID:',hash);
      const r=await client.submit(wire);
      await confirm(r,record);
      console.error('Receipt:',r.status,hash);
    }catch{
      current=current.hash?{state:'unknown',hash:current.hash}:{state:'cancelled'};
      console.error(current.hash?'Check receipt before any retry.':'Not submitted.');
    }
  }
  return async req=>{
    const keys=Object.keys(req).sort().join(',');
    if(keys==='amount,nonce,ticket,to'){
      check(ticket&&ticket===req.ticket&&now()<expires);
      ticket='';
      const op=transfer(req.to,req.amount,id,lastBalance);
      current={state:'review'};
      // The browser may close as soon as its owner switches to the terminal.
      // Keep the result available on the next authenticated refresh.
      const deadline=now()+120000;
      setImmediate(()=>void send(op,deadline));
      return current;
    }
    check(keys==='nonce');
    let {height}=await client.status();
    if(journal&&pending&&current.state==='unknown'&&!recovering){
      recovering=true;
      const record=pending;
      try{
        const receipt=await client.get('/v1/receipts/'+record.hash);
        height=await confirm(receipt,record);
      }catch{/* A missing or mismatched receipt is still unknown, even after expiry. */}
      finally{recovering=false}
    }
    const account=await client.account(id);
    lastBalance=account.balance;
    if(!['review','submitting','unknown'].includes(current.state)){
      ticket=random(); expires=now()+120000;
    }
    return {address:address(id),genesis:client.genesis,height,tlv:formatTLV(lastBalance),
      fee:formatTLV(String(fee)),ticket,...current};
  };
}

export function bridge(extension,secret,handle){
  check(/^[a-p]{32}$/.test(extension));
  const origin='chrome-extension://'+extension;
  const seen=new Set();
  const server=createServer({headersTimeout:5000,requestTimeout:7000,maxHeaderSize:4096},async(req,res)=>{
    const h=req.headers;
    res.setHeader('Cache-Control','no-store');
    const deny=()=>res.writeHead(403).end();
    if(h.host!==new URL(endpoint).host||h.origin!==origin||req.url!=='/wallet')return deny();
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Access-Control-Expose-Headers','X-Talva');
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','POST');
      res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Talva');
      return res.writeHead(204).end();
    }
    if(req.method!=='POST'||h['content-type']!=='application/json'||!(Number(h['content-length'])<=512)
      ||!/^[0-9a-f]{64}$/.test(h['x-talva']))return deny();
    try{
      let raw='';
      for await(const chunk of req){raw+=chunk.toString('utf8');check(raw.length<=512)}
      check(timingSafeEqual(Buffer.from(await mac(secret,'request',raw)),Buffer.from(h['x-talva'])));
      const data=JSON.parse(raw);
      check(JSON.stringify(data)===raw&&typeof data.nonce==='string'&&/^[0-9a-f-]{36}$/.test(data.nonce)
        &&seen.size<4096&&!seen.has(data.nonce));
      seen.add(data.nonce);
      let result;
      try{result=await handle(data)}catch{result={state:'rejected'}}
      const out=JSON.stringify(result);
      res.setHeader('Content-Type','application/json');
      res.setHeader('Content-Length',Buffer.byteLength(out));
      res.setHeader('X-Talva',await mac(secret,data.nonce,out));
      res.end(out);
    }catch{deny()}
  });
  server.maxConnections=8;
  server.setTimeout(15000,socket=>socket.destroy());
  return server;
}

async function main(){
  const [extension,file,legacyOption]=process.argv.slice(2), pin=process.env.TALVA_GENESIS;
  check(process.stdin.isTTY&&process.stderr.isTTY&&file&&/^[a-p]{32}$/.test(extension)&&
    /^[0-9a-f]{64}$/.test(pin)&&(!legacyOption||legacyOption==='--ka')&&process.argv.length<=5);
  const client=await Devnet.connect(rpc,pin);
  const bin=join(import.meta.dirname,'../wallet-desktop/.build/talva-wallet'+(process.platform==='win32'?'.exe':''));
  function native(cmd,...args){
    return execFileSync(bin,[cmd,resolve(file),...args],{
      encoding:'utf8',shell:false,stdio:['inherit','pipe','inherit'],maxBuffer:32768});
  }
  const [id,addr]=native('inspect').trim().split(/\r?\n/);
  check(address(id)===addr);
  await client.account(id);
  const secret=random();
  const journal=pendingJournal(resolve(file)+'.pending-transfer.json',id,pin);
  const handle=wallet({id,client,journal,approve:(genesis,body)=>{
    console.error('TALVA • Chrome extension '+extension+' • transfer • '+addr);
    return native('approve',genesis,body);
  }});
  const server=bridge(extension,secret,handle);
  server.on('error',()=>{console.error('Companion unavailable. Check port 19463.');process.exitCode=1});
  server.listen(19463,'127.0.0.1',()=>{
    console.error('TALVA • talva-devnet-1 • '+addr+'\nGenesis: '+pin+'\nExtension: '+extension);
    console.error('Session code (Chrome popup only): '+secret+'\nCtrl+C to revoke. Approve only your own exact transfers.');
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error('Use a terminal: set TALVA_GENESIS and run node companion.mjs EXTENSION_ID REGISTERED_VAULT. Check node, pin, native binary, account and pending journal.');process.exitCode=1});
}
