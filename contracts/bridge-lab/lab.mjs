// Single-process accounting lab. No RPC, external accounts, wallet or production mode.
// Consuming receipts from these synthetic ledgers can only change this instance.
import {createHash,generateKeyPairSync,randomBytes,sign,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {reviewRoute} from '../bridge-planner/plan.mjs';

const fixture=name=>JSON.parse(readFileSync(new URL('../bridge-planner/example.'+name+'.json',import.meta.url),'utf8'));
const policy='ef3783074e2deb58bc3fa6ed947c9e6d0f898ec87c59d9bfbed0abe76c2f9a2c';
const route=reviewRoute(fixture('request'),fixture('pins'),policy);
const source='source',destination='destination';
const max=BigInt(route.limits.maxTransferBaseUnits),min=BigInt(route.limits.minTransferBaseUnits);
const cap=BigInt(route.limits.maxOutstandingBaseUnits),windowCap=BigInt(route.limits.maxPerWindowBaseUnits);
const supply=100_000_000n,actors=['alice','bob'];
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key=()=>generateKeyPairSync('ml-dsa-65');
const message=(domain,payload)=>Buffer.from('TALVA/bridge-lab/'+domain+'/1\0'+JSON.stringify(payload));
const signed=(pair,domain,payload)=>sign(null,message(domain,payload),pair.privateKey).toString('hex');
const endpoint=kind=>kind==='lock'?[source,destination]:[destination,source];

function check(ok,text){if(!ok)throw Error('Bridge lab · '+text)}
function signature(pair,domain,payload,sig){
  check(typeof sig==='string'&&/^[0-9a-f]{6618}$/.test(sig)&&
    verify(null,message(domain,payload),pair.publicKey,Buffer.from(sig,'hex')),'invalid ML-DSA-65 signature');
}
function parse(text){
  check(typeof text==='string'&&text.length<=24000,'invalid or oversized message');
  const packet=JSON.parse(text);
  check(Array.isArray(packet)&&packet.length===2&&JSON.stringify(packet)===text,'noncanonical message');
  return packet;
}
function amount(units){
  check(typeof units==='string'&&/^[1-9]\d{0,6}$/.test(units),'use a positive integer in base units');
  const n=BigInt(units);
  check(n>=min&&n<=max,'transfer limit');
  return n;
}
function direction(kind){check(kind==='lock'||kind==='burn','invalid direction')}
export function quoteFee(kind,units){
  direction(kind);
  const n=amount(units);
  return String(kind==='lock'?(n+399n)/400n:0n);
}

function ledger(initial){
  return {height:1,balances:{alice:initial,bob:0n},nonce:{alice:0,bob:0},fees:0n,locked:0n,
    wrapped:0n,events:new Map(),consumed:new Set(),window:[]};
}
const sum=items=>items.reduce((n,x)=>n+x,0n);
const pending=(origin,target)=>sum([...origin.events].filter(([tx])=>!target.consumed.has(tx))
  .map(([,e])=>BigInt(e.intent.units)));

function reconcile({source:s,destination:d}){
  const mint=pending(s,d),release=pending(d,s);
  const original=sum(Object.values(s.balances)),issued=sum(Object.values(d.balances));
  check(original+s.locked+s.fees===supply,'source supply mismatch');
  check(issued===d.wrapped&&d.wrapped+mint+release===s.locked,'receipt backing mismatch');
  check(s.locked<=cap&&[s.locked,...Object.values(s.balances),...Object.values(d.balances)].every(v=>v>=0n),
    'outstanding cap or balance violation');
  return {pendingMint:String(mint),pendingRelease:String(release)};
}

// A fresh simulation has no import path for keys, route identities or balances.
export function createLab(){
  const session=randomBytes(32).toString('hex');
  const books={source:ledger(supply),destination:ledger(0n)};
  const committees={},owners={};
  for(const side of [source,destination]){
    committees[side]=[key(),key(),key()];
    owners[side]={alice:key(),bob:key()};
  }
  let paused=null;
  function change(side,mutate){
    const next=structuredClone(books[side]);
    const output=mutate(next);
    // Cross-book assertions are a test oracle, never a substitute for proof verification.
    reconcile({...books,[side]:next});
    books[side]=next;
    return output;
  }
  function intent(kind,sender,payee,units,fee,nonce,expires){
    direction(kind);
    check(actors.includes(sender)&&actors.includes(payee),'unknown synthetic account');
    check(quoteFee(kind,units)===fee,'incorrect fee');
    check(Number.isSafeInteger(nonce)&&nonce>=0&&Number.isSafeInteger(expires)&&expires>0,'nonce or expiry');
    const [from,to]=endpoint(kind);
    return {version:1,session,route:route.routeIdentity,policy,kind,from:route[from],to:route[to],
      sender,payee,units,fee,nonce,expires};
  }
  function canonical(body,kind){
    check(body&&typeof body==='object'&&body.kind===kind,'direction mismatch');
    const {sender,payee,units,fee,nonce,expires}=body;
    check(JSON.stringify(body)===JSON.stringify(intent(kind,sender,payee,units,fee,nonce,expires)),
      'wrong asset, network, session or policy');
  }
  function prepare(kind,sender,payee,units,fee){
    direction(kind);
    const [from]=endpoint(kind),state=books[from];
    const body=intent(kind,sender,payee,units,fee,state.nonce[sender],state.height+30);
    return JSON.stringify([body,signed(owners[from][sender],'request',body)]);
  }
  function submit(wire){
    check(!paused,'paused');
    const [body,sig]=parse(wire);
    const {kind,sender}=body;
    direction(kind);
    const [from]=endpoint(kind);
    canonical(body,kind);
    signature(owners[from][sender],'request',body,sig);
    return change(from,state=>{
      check(state.nonce[sender]===body.nonce&&body.expires>state.height,'duplicate nonce or expired request');
      const n=BigInt(body.units),fee=BigInt(body.fee);
      check(state.balances[sender]>=n+fee,'insufficient funds');
      check(state.events.size<512,'simulation history full');
      state.window=state.window.filter(x=>state.height-x.height<route.limits.windowSeconds);
      check(sum(state.window.map(x=>x.n))+n<=windowCap,'rolling limit');
      state.window.push({height:state.height,n});
      state.balances[sender]-=n+fee;
      state.fees+=fee;
      state.nonce[sender]++;
      if(kind==='lock')state.locked+=n;
      else state.wrapped-=n;
      const tx=hash(body);
      state.events.set(tx,{intent:body,tx,index:0,height:state.height});
      return tx;
    });
  }
  function advance(side,blocks){
    check(side===source||side===destination,'invalid ledger');
    check(Number.isSafeInteger(blocks)&&blocks>=1&&blocks<=1000000&&
      Number.isSafeInteger(books[side].height+blocks+30),'invalid virtual height increment');
    books[side].height+=blocks;
  }
  // Only the originating ledger can produce a receipt for its own stored event.
  function attest(kind,tx){
    direction(kind);
    const [from]=endpoint(kind),state=books[from],event=state.events.get(tx);
    check(event,'missing recorded event');
    check(state.height-event.height>=Math.max(2,route.finality[from].minBlocksAfterEvent),'wait for block buffer');
    const body={event,checkpoint:state.height};
    return JSON.stringify([body,[0,1].map(i=>[i,signed(committees[from][i],'checkpoint',body)])]);
  }
  function consume(kind,wire){
    direction(kind);
    check(!paused,'paused');
    const [from,to]=endpoint(kind);
    const [payload,signatures]=parse(wire);
    const {event,checkpoint}=payload;
    canonical(event.intent,kind);
    check(event.tx===hash(event.intent)&&event.index===0,'wrong event identity');
    check(Number.isSafeInteger(checkpoint)&&Number.isSafeInteger(event.height)&&event.height>0&&
      checkpoint-event.height>=Math.max(2,route.finality[from].minBlocksAfterEvent),'invalid checkpoint');
    check(Array.isArray(signatures)&&signatures.length===2,'two checkpoint signatures required');
    let previous=-1;
    for(const entry of signatures){
      check(Array.isArray(entry)&&entry.length===2,'invalid signature pair');
      const [i,sig]=entry;
      check(Number.isInteger(i)&&i>previous&&i<3,'distinct ordered attesters required');
      signature(committees[from][i],'checkpoint',payload,sig);
      previous=i;
    }
    return change(to,state=>{
      // The only event per transaction has index zero. Each spent set is scoped
      // to a single pinned route, session and direction.
      check(!state.consumed.has(event.tx),'event already consumed');
      const n=BigInt(event.intent.units);
      if(kind==='lock')state.wrapped+=n;
      else{
        check(state.locked>=n,'insufficient escrow');
        state.locked-=n;
      }
      state.balances[event.intent.payee]+=n;
      state.consumed.add(event.tx);
      return {action:kind==='lock'?'mint':'release',payee:event.intent.payee,units:event.intent.units};
    });
  }
  function snapshot(){
    const show=state=>({height:state.height,balances:Object.fromEntries(actors.map(a=>[a,String(state.balances[a])])),
      nextNonce:{...state.nonce},outgoing:state.events.size,consumed:state.consumed.size});
    return {mode:'isolated-accounting-simulation',executionAvailable:route.executionAvailable,
      independentVerification:route.independentVerification,paused:!!paused,
      routeIdentity:route.routeIdentity,policyFingerprint:policy,decimals:route.source.decimals,
      source:show(books.source),destination:show(books.destination),
      supply:String(supply),fees:String(books.source.fees),locked:String(books.source.locked),
      wrapped:String(books.destination.wrapped),...reconcile(books)};
  }
  function pause(){
    check(!paused,'already paused');
    paused={source:books.source.height,destination:books.destination.height};
  }
  function resume(){
    check(paused&&[source,destination].every(side=>books[side].height-paused[side]>=12),'resume delay');
    reconcile(books);
    paused=null;
  }
  return Object.freeze({prepare,submit,advance,attest,consume,snapshot,pause,resume});
}
