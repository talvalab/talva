import {createIncidents,scheduleSampling} from './incidents.mjs';
import {readSiteSignals} from '../../apps/site/edge-signals.mjs';
import {readStagingStatus} from './staging.mjs';
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {audit,auditCheck,propose,totals,unit,frozen,verifyReview} from './ledger.mjs';
import {timingSafeEqual} from 'node:crypto';
import {checkAction,reviewOwnerChallenge,parseRequest} from './authorization.mjs';
import {chainAnalytics} from './analytics.mjs';
import {cashFlow,createHostMonitor,labSnapshot,releaseDesk,siteMonitor,warnings} from './desk.mjs';
import {receiptWindow} from './receipts.mjs';
import {binding, canonical, Denied, fields, id, publicID, requireThat, sha, threshold} from './policy.mjs';
import {overview, inspectReceipt, watchAccount, notOlder} from './network.mjs';
import {createFleet, withheldFees, accountingBlock} from './fleet.mjs';

const files=new Map([['/owner-mark.svg',['../../packages/brand/owner.svg','image/svg+xml']],['/talva.css',['../../packages/design-tokens/talva.css','text/css']],['/',['index.html','text/html']],['/dashboard.js',['dashboard.js','text/javascript']],['/incidents.js',['incidents.js','text/javascript']],['/console.js',['console.js','text/javascript']],['/console.css',['console.css','text/css']]]);
const sidName='__Host-talva';
const loginTTL=60000, sessionTTL=300000;
function readCookie(req) {
  const entries=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(sidName+'='));
  requireThat(entries.length===1);
  return entries[0].slice(sidName.length+1);
}
async function body(req) {
  requireThat(req.headers['content-type']==='application/json');
  const max=req.url==='/private/review'?32768:16384;
  requireThat(!req.headers['content-encoding']&&Number(req.headers['content-length'])<=max);
  const chunks=[];let size=0;
  for await(const c of req){size+=c.length;requireThat(size<=max);chunks.push(c)}
  return parseRequest(Buffer.concat(chunks).toString('utf8'));
}
export function createOwnerServer(store,tls,{clock=Date.now,rpcPort=18545,canaryDir=null,expectedGenesis=null,watchedTreasury=null,cometGenesis=null,fleetPorts,
  operations=null,staging=null,continuity=null,controlDir=null,sitePort,siteSignals,labFolder,labDigest}={}) {
  const policy=store.read().policy, origin=policy.origin;
  const host=new URL(origin).host, kid=publicID(policy.owner);
  const fleet=createFleet(fleetPorts,{chain:policy.chainId,app:expectedGenesis,comet:cometGenesis,primaryPort:rpcPort});
  const monitor=createHostMonitor(tls.cert,controlDir), observeSites=siteMonitor(sitePort);
  const labs=labSnapshot(labFolder,labDigest);
  const incidents=createIncidents(clock),idleMonitor=createHostMonitor(tls.cert,controlDir);
  let nextReading=0,committed=0;
  function observe(order,sample){
    if(order<=committed)return;
    incidents.observe(sample);
    committed=order;
  }
  function maintenance(state,now){
    if(!operations)return null;
    const rows=operations.status(now);
    requireThat(rows.every(x=>x.revision===(state.siteHeads?.[x.site]??0)),'maintenance history mismatch');
    return rows;
  }
  function readyToStage(data,now){
    const b=continuity?.status(),current=staging?.status(now);
    requireThat(b?.state==='verified'&&b.backupAt<=now&&b.drillAt<=now&&now-b.backupAt<=86400000);
    requireThat(current?.state==='ready'&&canonical(current.candidate)===canonical(data));
  }
  let session=null, seenHead=null, attempts=0, windowStart=clock();
  const nonces=new Map();
  function issue(action,data,now,sessionTag=null,proofs=null) {
    for (const [n,c] of nonces) if(c.challenge.expires<=now) nonces.delete(n);
    requireThat(nonces.size<32,'capacity');
    const challenge={...binding(policy),kid,action,nonce:id(),issued:now,expires:now+loginTTL,sessionTag:action==='maintenance'?null:sessionTag,data};
    reviewOwnerChallenge(challenge,policy,now);
    nonces.set(challenge.nonce,{challenge,sessionTag,proofs});
    return challenge;
  }
  function consume(input,action,tag=null) {
    fields(input,'nonce proof');
    const saved=nonces.get(input.nonce),c=saved?.challenge,now=clock();
    requireThat(c&&c.action===action&&saved.sessionTag===tag);
    nonces.delete(input.nonce);
    reviewOwnerChallenge(c,policy,now);
    threshold('owner',c,[input.proof],[policy.owner],1);
    return c;
  }
  const server=createServer({...tls,minVersion:'TLSv1.3',maxHeaderSize:8192,requestTimeout:5000,headersTimeout:5000},async(req,res)=>{
    const path=req.url;
    let signal='origin';
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'");
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), usb=(), payment=()');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(data))};
    try {
      requireThat(req.headers.host===host && req.socket.remoteAddress==='127.0.0.1');
      if(req.method==='GET' && files.has(path)){
        const [name,mime]=files.get(path);
        const file=readFileSync(new URL('../../apps/owner-console/'+name,import.meta.url));
        res.writeHead(200,{'Content-Type':mime+';charset=utf-8'});res.end(file);return;
      }
      requireThat(req.method==='POST' && req.headers.origin===origin);
      requireThat(!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site']==='same-origin');
      signal='format';
      const now=clock();
      if(now-windowStart>=60000){windowStart=now;attempts=0}
      if(++attempts>90){incidents.block('limit');return send(429,{error:'rate limited'})}
      const input=await body(req);
      if(frozen(store.read())){signal='frozen';throw new Denied()}
      if(path==='/auth/challenge') {
        requireThat(input===null); return send(200,issue('login',null,clock()));
      }
      if(path==='/auth/verify') {
        signal='login';
        const c=consume(input,'login');
        const token=id(),csrf=id();
        store.change(s=>audit(s,'login','accepted',clock(),sha(canonical(c)),kid));
        nonces.clear();
        session={digest:sha(token),csrf,issued:clock(),expires:clock()+sessionTTL,tag:id()};
        res.setHeader('Set-Cookie',sidName+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=300');
        return send(200,{csrf,expires:session.expires});
      }
      const auth=session;
      const requireSession=()=>{
        signal='session';
        requireThat(auth && auth===session && auth.issued<=clock() && auth.expires>clock()
          && timingSafeEqual(Buffer.from(auth.digest),Buffer.from(sha(readCookie(req)))));
        signal='csrf';
        requireThat(/^[a-f0-9]{64}$/.test(req.headers['x-talva-csrf']??'')
          && timingSafeEqual(Buffer.from(auth.csrf),Buffer.from(req.headers['x-talva-csrf'])));
        signal='policy';
      };
      requireSession();
      if(path==='/private/logout') {
        requireThat(input===null);
        session=null;nonces.clear();
        res.setHeader('Set-Cookie',sidName+'=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        store.change(s=>audit(s,'logout','revoked',clock(),null,kid));
        return send(200,{revoked:true});
      }
      if(path==='/private/overview') {
        requireThat(input===null);
        const order=++nextReading;
        let [network,nodes]=await Promise.all([overview(policy.chainId,rpcPort,expectedGenesis,watchedTreasury,seenHead),fleet()]);
        network=withheldFees(network,nodes);
        requireSession();
        // An older in-flight request must not overwrite a newer observation.
        if(network.state==='observed'){
          if(notOlder(network,seenHead))seenHead={height:network.height,stateRoot:network.stateRoot};
          else network={state:'inconsistent',source:'Local RPC unavailable or inconsistent',observedAt:network.observedAt};
        }
        const [analytics,sites]=await Promise.all([
          chainAnalytics(network,nodes,{rpcPort,expectedGenesis,chainId:policy.chainId,cometGenesis,fleetPorts}),
          observeSites()]);
        requireSession();
        if(network.state==='observed'&&!notOlder(network,seenHead))return send(409,{error:'refresh required'});
        const s=store.read(),host=monitor();
        const backup=continuity?.status()??{state:'not configured'};
        let controls=null;
        let damaged=false;
        try{controls=maintenance(s,clock())}catch{damaged=true}
        const alerts=warnings({nodes,network,host,continuity:backup,sites,controls,labs,now:clock(),s});
        if(damaged){
          alerts.unshift({level:'danger',title:'Site approvals suspended',detail:'Verify signed revisions and the independent control history.'});
        }
        if(frozen(s))throw new Denied();
        const candidate=staging?.status(clock())??{state:'unavailable'};
        if(candidate.state==='invalid')alerts.push({level:'danger',title:'Staging suspended',detail:'Check the candidate, approvals and promotion history.'});
        let release={source:'No staging canary configured'};
        if(canaryDir) {
          try{release={source:'Local staging canary · signed',...readStagingStatus(canaryDir,policy,clock())}}
          catch{release={source:'Canary unavailable or signature invalid'}}
        }
        requireSession();
        observe(order,{nodes,sites,host,controls,network,analytics});
        const signals=incidents.snapshot();
        signals.edge=readSiteSignals(siteSignals,signals.now);
        return send(200,{network,nodes,analytics,host,labs,sites,controls,backup,releaseDesk,alerts,signals,
          accounts:s.accounts??[],budgets:s.budgets??[],cashFlow:cashFlow(s.entries,s.budgets),
          reviews:(s.reviews??[]).map(({operation,verifiedAt,signers})=>({operation,verifiedAt,signers})),
          release,candidate,owner:kid,instance:policy.instance,epoch:policy.epoch,entries:s.entries,
          totals:totals(s.entries),queue:s.queue,audit:s.audit.slice(-40),head:auditCheck(s),
          environment:policy.environment,chainId:policy.chainId,expires:auth.expires});
      }
      if(path==='/private/receipts'){
        requireThat(input===null);
        const source=await fleet();requireSession();
        if(accountingBlock(source)||source.primary?.state!=='observed')return send(422,{error:'data unavailable'});
        const result=await receiptWindow(policy.chainId,rpcPort,expectedGenesis,seenHead);
        requireSession();
        return send(200,result);
      }
      if(path==='/private/receipt' || path==='/private/watch') {
        fields(input,'id');
        const inspect=path==='/private/watch'?watchAccount:inspectReceipt;
        let result;
        const suppressed=accountingBlock(await fleet());
        requireSession();
        if(suppressed)return send(422,{error:'data unavailable'});
        try{result=await inspect(input.id,policy.chainId,rpcPort,expectedGenesis,seenHead)}catch{return send(422,{error:'data unavailable'})}
        requireSession();
        return send(200,result);
      }
      if(path==='/private/review'){
        fields(input,'operation proofs');
        requireThat(Array.isArray(input.proofs)&&input.proofs.length<=5);
        for(const proof of input.proofs)fields(proof,'kid signature');
        const data={operation:input.operation,digest:sha(canonical(input.proofs))};
        verifyReview(store.read(),data,input.proofs,clock());
        return send(200,issue('review',data,clock(),auth.tag,input.proofs));
      }
      if(path==='/private/challenge') {
        fields(input,'action data');
        requireThat(input.action!=='review');
        const state=store.read();
        checkAction(input.action,input.data,state);
        if(input.action==='promote')readyToStage(input.data,clock());
        if(input.action==='maintenance'){
          requireThat(maintenance(state,clock()));
          operations.validate(input.data,clock());
        }
        if(['backup','drill'].includes(input.action)){
          const status=continuity?.status();
          requireThat(status&&(input.action==='backup'||(status.state!=='invalid'&&status.backupAt)));
        }
        const data=input.action==='checkpoint'?{auditRoot:auditCheck(store.read())}:input.data;
        return send(200,issue(input.action,data,clock(),auth.tag));
      }
      if(path==='/private/confirm') {
        signal='approval';
        const pending=nonces.get(input?.nonce);
        requireThat(pending && pending.challenge.action!=='login');
        const c=consume(input,pending.challenge.action,auth.tag);
        signal='policy';
        const result=store.change(s=>{
          const now=clock(), digest=sha(canonical(c));
          requireThat(now<c.expires && auth.expires>now);
          checkAction(c.action,c.action==='checkpoint'?null:c.data,s);
          let out={confirmed:c.action};
          if(c.action==='lockdown')s.freeze={epoch:policy.epoch,at:now};
          if(c.action==='promote'){
            readyToStage(c.data,now);
            out.staged=staging.publish(c.data,now);
          }
          if(c.action==='maintenance'){
            requireThat(maintenance(s,now));
            operations.validate(c.data,now);
            out.site=operations.publish({challenge:c,proof:input.proof},now);
            (s.siteHeads??={})[c.data.site]=out.site.revision;
          }
          if(c.action==='observe')(s.accounts??=[]).push({...c.data,time:now});
          if(c.action==='unwatch')s.accounts=s.accounts.filter(row=>row.id!==c.data.id);
          if(c.action==='review')(s.reviews??=[]).push(verifyReview(s,c.data,pending.proofs,now));
          if(c.action==='budget')(s.budgets??=[]).push({...c.data,time:now});
          if(c.action==='backup'||c.action==='drill')out.backup=continuity[c.action](now);
          if(c.action==='entry') s.entries.push({...c.data,denomination:unit(c.data.asset),source:'owner',time:now,operation:c.nonce});
          if(c.action==='prepare') {const proposal=propose(policy,c,now);s.queue.push(proposal);out.proposal=proposal}
          if(c.action==='checkpoint') {
            requireThat(c.data.auditRoot===auditCheck(s),'audit changed');
            out.checkpoint={challenge:c,proof:input.proof};s.checkpoints.push(out.checkpoint);
          }
          audit(s,c.action,'accepted',now,digest,kid);
          if(c.action==='export') out.report={time:now,chainId:policy.chainId,entries:s.entries,totals:totals(s.entries),queue:s.queue,audit:s.audit,checkpoints:s.checkpoints,
            cashFlow:cashFlow(s.entries,s.budgets),reviews:s.reviews??[],budgets:s.budgets??[],accounts:s.accounts??[]};
          return out;
        });
        if(c.action==='logout-all'||c.action==='lockdown'){session=null;nonces.clear();
          res.setHeader('Set-Cookie',sidName+'=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')}
        return send(200,result);
      }
      throw new Denied();
    }catch(e){
      if(e instanceof Denied){
        if(req.method==='POST')incidents.block(signal);
        // Fixed event type, no secrets, addresses or arbitrary caller-provided text.
        if(attempts>0 && attempts<=90 && req.method==='POST' && req.headers.origin===origin && req.headers.host===host) {
          try {store.change(s=>audit(s,'request','rejected',clock()))}catch{session=null}
        }
        return send(403,{error:'denied'});
      }
      session=null;nonces.clear();
      return send(503,{error:'unavailable'});
    }
  });
  scheduleSampling(server,async()=>{
    const order=++nextReading;
    const [nodes,sites]=await Promise.all([fleet(),observeSites()]);
    let controls=null;
    if(operations)try{controls=maintenance(store.read(),clock())}catch{/* keep unknown */}
    return {order,nodes,sites,controls,host:idleMonitor()};
  },({order,...sample})=>observe(order,sample));
  server.maxConnections=16;
  server.setTimeout(8000,socket=>socket.destroy());
  return server;
}
