// Short-lived, exact-purpose local verifier. No wallet methods, RPC proxy, or signing.
import {createHash,randomBytes} from 'node:crypto';
import {Interface} from '../../../contracts/node_modules/ethers/lib.esm/index.js';
import {handle} from '../../../packages/sdk/index.ts';

const id = /^[a-f0-9]{64}$/;
const challengeId = /^0x[a-f0-9]{64}$/;
const address = /^0x[a-f0-9]{40}$/;
const numeric = /^(0|[1-9][0-9]*)$/;
const allowed = new Set(['/api/talva-pass/info','/api/talva-pass/challenge','/api/talva-pass/verify']);
const protocol = new Interface(['event UseExercised(uint256 indexed tokenId,address indexed user,bytes32 indexed appScope,bytes32 action,bytes32 challenge)']);
export const digestHex = value => createHash('sha256').update(value).digest('hex');
export const bytesHash = value => '0x'+digestHex(value);
export function scopeFor(origin) {
  return bytesHash('TALVA/pass/reference-site/v1\0'+origin);
}
export const tournamentAction = bytesHash('TALVA/pass/action/v1\0tournament-entry');
const ensure = (ok,reason='Invalid request') => {if(!ok) throw Error(reason);};

function immutableOrigin(origin) {
  const m = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(origin);
  ensure(m && +m[1]>=1024 && +m[1]<=65535,'A numeric loopback origin is required.');
  return m[0];
}
const receiptFields = ['success','reverted'];

async function limitedJson(req) {
  ensure(req.headers['content-type'] === 'application/json');
  const length=req.headers['content-length'];
  ensure(typeof length === 'string' && /^[1-9][0-9]{0,2}$/.test(length) && +length<=512);
  const timeout=setTimeout(()=>req.destroy(),2500);
  try {
    const data=[]; let size=0;
    for await(const chunk of req) {
      size+=chunk.length;
      ensure(size<=+length);
      data.push(chunk);
    }
    ensure(size===+length);
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(data)));
  } finally { clearTimeout(timeout); }
}
function exactObject(data,keys) {
  return data && typeof data === 'object' && !Array.isArray(data) &&
    Object.keys(data).length === keys.length && keys.every(k=>Object.hasOwn(data,k));
}
function matchingUse(r,c) {
  ensure(r && r.kind==='evm-call' && r.sender===c.user && r.to===c.collection &&
    r.txId===c.txId && r.value==='0' && receiptFields.includes(r.status) &&
    Number.isSafeInteger(r.height) && r.height>=c.minHeight,
    'Receipt does not match the requested wallet and contract.');
  ensure(r.status === 'success' && r.height<=c.validThroughHeight,
    'The transaction did not exercise the requested permission before expiry.');
  ensure(Array.isArray(r.logs) && r.logs.length===1,'The receipt does not contain exactly one use event.');
  const log=r.logs[0];
  ensure(log?.address===c.collection,'Event contract mismatch.');
  const event=protocol.parseLog({data:log.data,topics:log.topics});
  ensure(event?.name === 'UseExercised' &&
    event.args.tokenId.toString() === c.tokenId && event.args.user.toLowerCase() === handle(c.user) &&
    event.args.appScope === c.appScope && event.args.action === c.action && event.args.challenge === c.challenge,
    'The event does not match this challenge, item, app and action.');
}

export function makePassApi({origin,client,collection,user,tokenId,grantHeight,validThroughHeight,deployTx,mintTx,grantTx,runtimeHash},
    {now=Date.now,random=()=>randomBytes(32)}={}) {
  origin=immutableOrigin(origin);
  ensure(client && typeof client.status==='function' && typeof client.get==='function' &&
    id.test(client.genesis) && !/^0+$/.test(client.genesis) && address.test(collection) &&
    id.test(user) && typeof tokenId === 'string' && numeric.test(tokenId) && BigInt(tokenId)>0n &&
    Number.isSafeInteger(grantHeight) && Number.isSafeInteger(validThroughHeight) && grantHeight>0 &&
    validThroughHeight>=grantHeight && [deployTx,mintTx,grantTx,runtimeHash].every(v=>id.test(v)), 'Invalid session configuration.');
  const appScope=scopeFor(origin), action=tournamentAction;
  let pending=null, busy=false;
  const publicState=Object.freeze({network:'talva-devnet-1',chainId:771811,genesis:client.genesis,
    collection,user,tokenId,grantHeight,validThroughHeight,deployTx,mintTx,grantTx,runtimeHash,appScope,action});
  function review(challenge) {
    const p=pending;
    ensure(p && p.expiresAt>now() && p.challenge===challenge,'Request absent, stale, or not issued by this local verifier session.');
    return {...p,...publicState};
  }
  async function status() {
    const s=await client.status();
    ensure(s.network==='talva-devnet-1' && Number(s.chainId)===771811 && s.genesis===client.genesis &&
      Number.isSafeInteger(s.height) && s.height>=grantHeight,'Pinned devnet is not available.');
    return s;
  }
  async function handleHttp(req,res) {
    const send=(status,body)=>{if(res.destroyed)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
    if (!allowed.has(req.url)) return send(404,{error:'Unknown Pass request.'});
    const expected = new URL(origin).host;
    const remote=req.socket.remoteAddress;
    if (req.headers.host!==expected || remote!=='127.0.0.1' || req.headers['sec-fetch-site']==='cross-site' ||
      (req.headers.origin && req.headers.origin!==origin)) return send(403,{error:'Loopback same-origin only.'});
    if (busy) return send(429,{error:'Verifier busy. Try again later.'});
    if (req.url==='/api/talva-pass/info' && req.method==='GET') return send(200,publicState);
    if (req.method!=='POST') return send(405,{error:'Unsupported method.'});
    if (req.headers.origin!==origin || req.headers['x-talva-pass']!=='v1')
      return send(403,{error:'Same-origin app request required.'});
    busy=true;
    try {
      const input=await limitedJson(req);
      if (req.url==='/api/talva-pass/challenge') {
        ensure(exactObject(input,[]));
        const s=await status();
        ensure(s.height<validThroughHeight,'The grant has expired or no full block remains.');
        const challenge='0x'+random().toString('hex');
        ensure(challengeId.test(challenge) && !/^0x0+$/.test(challenge));
        pending={challenge,minHeight:s.height+1,expiresAt:now()+180000};
        return send(200,pending);
      }
      if (req.url!=='/api/talva-pass/verify') return send(405,{error:'Unsupported method.'});
      ensure(exactObject(input,['challenge','txId']) && challengeId.test(input.challenge) && id.test(input.txId));
      const c=review(input.challenge);
      const s=await status();
      const deployed=await client.get('/v1/contracts/'+collection);
      ensure(typeof deployed.code==='string' && /^0x(?:[a-f0-9]{2})+$/.test(deployed.code) &&
        digestHex(Buffer.from(deployed.code.slice(2),'hex'))===runtimeHash,'Pinned contract bytes do not match.');
      const r=await client.get('/v1/receipts/'+input.txId);
      matchingUse(r,{...c,txId:input.txId});
      ensure(r.height<=s.height,'The receipt height is not visible at the pinned node yet.');
      review(input.challenge);
      pending=null; // Consume only after all checks, while serialized. Never authorize twice.
      return send(200,{status:'verified',txId:r.txId,height:r.height,action:'Tournament entry',tokenId,collection,
        evidence:'Matched at the pinned local node; not a light-client proof.'});
    } catch (error) {
      if (Object.hasOwn(error,'status') && error.status===404) return send(404,{error:'Receipt not found at the pinned node.'});
      return send(400,{error:'Request, grant, or receipt could not be verified.'});
    } finally {
      busy=false;
    }
  }
  return Object.freeze({handleHttp,review,publicState});
}
