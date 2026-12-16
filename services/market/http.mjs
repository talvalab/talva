// Local paper market only. No access to node, wallet keys, exchange API, or funds.
import {randomBytes} from 'node:crypto';
import {PaperAuth} from './auth.mjs';
import {createMarket} from './engine.mjs';

const PREFIX='/api/market/';
const COOKIE='talva_paper';
const ttl=20*60*1000;
const json=(res,status,v)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v))};
const err=(code,message)=>Object.assign(new Error(message),{status:code});
const isObject=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,fields)=>isObject(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
async function body(req){
  if(req.headers['content-type']!=='application/json')throw err(415,'Use application/json');
  const declared=Number(req.headers['content-length']);
  if(Number.isFinite(declared)&&declared>20000)throw err(413,'Request too large');
  let n=0;const parts=[];
  for await(const piece of req){
    n+=piece.length;if(n>20000)throw err(413,'Request too large');parts.push(piece);
  }
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)))}
  catch{throw err(400,'Invalid JSON')}
}
export function createMarketHTTP(){
  const sessions=new Map();
  const authByOrigin=new Map();
  const sample=createMarket();
  const summary=({account=null,engine}={})=>({
    ...(engine?engine.snapshot():{...sample.snapshot(),balances:null,orders:[],trades:[]}),
    account,simulation:true
  });
  return async function market(req,res){
    try{
      const actionPath=req.url.slice(PREFIX.length);
      if(!['snapshot','challenge','confirm','logout'].includes(actionPath))throw err(404,'Not found');
      const origin='http://'+req.headers.host;
      if(!/^(?:localhost|127\.0\.0\.1):[0-9]{1,5}$/.test(req.headers.host??'')||
         Number(req.headers.host.split(':').at(-1))!==req.socket.localPort)throw err(403,'Loopback only');
      if(req.headers['sec-fetch-site']==='cross-site'||(req.method==='POST'&&req.headers.origin!==origin))
        throw err(403,'Same-site paper session required');
      let auth=authByOrigin.get(origin);
      if(!auth){auth=new PaperAuth({origin});authByOrigin.set(origin,auth)}
      for(const [id,s] of sessions)if(s.expires<=Date.now())sessions.delete(id);
      let id=(req.headers.cookie??'').split(/;\s*/).map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
      let s=sessions.get(id);
      if(s?.origin!==origin){id=undefined;s=undefined}
      const bind=()=>{
        if(sessions.size>=64)throw err(429,'Paper sessions are full');
        id=randomBytes(32).toString('hex');
        s={origin,expires:Date.now()+ttl,account:null,engine:null};
        sessions.set(id,s);
        res.setHeader('Set-Cookie',COOKIE+'='+id+'; HttpOnly; SameSite=Strict; Path=/api/market; Max-Age=1200');
      };
      if(actionPath==='snapshot'){
        if(req.method!=='GET')throw err(405,'Method not allowed');
        return json(res,200,summary(s));
      }
      if(req.method!=='POST')throw err(405,'Method not allowed');
      const v=await body(req);
      if(actionPath==='logout'){
        if(!exact(v,[]))throw err(400,'Invalid request');
        if(id)sessions.delete(id);
        res.setHeader('Set-Cookie',COOKIE+'=; HttpOnly; SameSite=Strict; Path=/api/market; Max-Age=0');
        return json(res,200,summary());
      }
      if(actionPath==='challenge'){
        if(!exact(v,['action','terms'])||!['login','order','cancel'].includes(v.action)||!isObject(v.terms))
          throw err(400,'Invalid paper action');
        if(v.action!=='login'&&!s?.account)throw err(401,'Connect a paper wallet first');
        if(v.action==='login'&&s?.account)throw err(409,'Log out to switch wallets');
        if(!s)bind();
        if((s.nextIssue??0)>Date.now())throw err(429,'Wait before requesting another challenge');
        s.nextIssue=Date.now()+300;
        const challenge=auth.issue({action:v.action,...(s.account?{account:s.account}:{}),terms:v.terms,session:id});
        return json(res,200,{challenge});
      }
      if(!s||!exact(v,['challenge','proof'])||typeof v.challenge!=='string'||typeof v.proof!=='string')
        throw err(400,'Need the matching paper challenge and proof');
      if((s.nextConfirm??0)>Date.now())throw err(429,'Wait before trying another confirmation');
      s.nextConfirm=Date.now()+300;
      const verified=auth.consume({challenge:v.challenge,proof:v.proof,session:id});
      if(verified.action==='login'){
        if(s.account)throw err(409,'Log out to switch wallets');
        const loggedAccount=verified.account;
        const old=id;
        sessions.delete(old);
        bind();
        s.account=loggedAccount;s.engine=createMarket();
        return json(res,200,summary(s));
      }
      if(!s.engine||verified.account!==s.account)throw err(403,'Wrong paper wallet');
      let result;
      try{
        if(verified.action==='order')result=s.engine.submit(verified.terms);
        else if(verified.action==='cancel')result=s.engine.cancel(verified.terms.id);
        else throw err(400,'Unsupported paper action');
      }catch(e){if(e instanceof RangeError)throw err(422,e.message);throw e}
      return json(res,200,{...summary(s),receipt:result.receipt??result});
    }catch(e){return json(res,e.status??400,{error:e.status?e.message:'Paper action rejected'})}
  };
}
