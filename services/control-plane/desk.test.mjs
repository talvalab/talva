// End-to-end owner actions over CA-pinned loopback HTTPS, using only keys generated
// in fresh private POSIX temp directories. RPC, site probes and public access are off.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createPrivateKey,generateKeyPairSync} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {request} from 'node:https';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reviewOwnerChallenge} from './authorization.mjs';
import {createContinuity} from './continuity.mjs';
import {auditCheck,loadState} from './ledger.mjs';
import {siteGuard,siteOperations} from './operations.mjs';
import {createStaging} from './staging.mjs';
import {releasePlan} from '../deploy-agent/agent.mjs';
import {approve,binding,canonical,id,publicID,recoveryIntent,toPublic} from './policy.mjs';
import {createOwnerServer} from './server.mjs';

const host='127.0.0.1', cli=join(import.meta.dirname,'cli.mjs');
const pause={site:'pay',mode:'pause',durationSeconds:300,expectedRevision:0};
const resume={site:'pay',mode:'resume',durationSeconds:0,expectedRevision:1};
const env={PATH:process.env.PATH};
const run=(args,status=0,extra={})=>{
  const result=spawnSync(process.execPath,[cli,...args],{env:{...env,...extra},timeout:20000,encoding:'utf8'});
  assert.equal(result.status,status,result.stderr);
};
const read=p=>readFileSync(p);
const signed=(c,key)=>({nonce:c.nonce,proof:approve(key,'owner',c)});

// Exercise the disposable interactive CLI. Send an answer only after the
// review prompt. Keep the challenge, terminal transcript and proof out of logs.
function signLockdown(offline,challenge,answer){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,'sign',offline],{env,timeout:10000});
    let text='',sent=false,answered=false;
    child.once('error',reject);
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      text+=chunk;
      if(!sent && text.includes('Paste one challenge line')){
        sent=true;
        child.stdin.write(JSON.stringify(challenge)+'\n');
      }
      if(!answered && text.includes('Type APPROVE to sign')){
        answered=true;
        child.stdin.write(answer+'\n');
      }
    });
    child.once('close',status=>{
      const proof=text.match(/\{"kid":"[a-f0-9]{64}","signature":"[a-zA-Z0-9_-]{4412}"\}/);
      resolve({status,proof:proof?JSON.parse(proof[0]):null,warning:text.includes('Two recovery holders')});
    });
  });
}

async function fixture(t){
  const home=mkdtempSync(join(realpathSync(tmpdir()),'talva-desk-'));
  const dir=join(home,'disposable'),control=join(dir,'control'),offline=join(dir,'offline');
  const sealPath=join(dir,'seal.bin');
  let server,store,auth={},now=Date.now(),controls;
  async function stop(){
    if(server){
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
      server=null;
    }
    store?.close();
    store=null;
  }
  t.after(async()=>{await stop();rmSync(home,{recursive:true,force:true})});
  const socket=createServer();
  await new Promise((yes,no)=>socket.once('error',no).listen(0,host,yes));
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  run(['dev-init',dir,String(port)]);
  const key=name=>createPrivateKey({key:read(join(offline,name+'.pem')),passphrase:read(join(offline,'dev-unlock.bin'))});
  const original=key('owner'),policy=JSON.parse(read(join(offline,'policy.json')));
  const ca=read(join(control,'tls.crt')), seal=read(sealPath);
  now=Date.now();
  function provision(label='first',status=0){
    const journal=join(home,label+'-sites'),pin=join(home,label+'-pin.json');
    run(['site-trust',control,sealPath,pin],status,{TALVA_SITE_OPERATIONS:journal});
    if(status===0)controls={journal,pin};
    return {journal,pin};
  }
  async function start(options={}){
    assert(!store);
    store=loadState(control,seal);
    const operations=controls?siteOperations(controls.journal,store.read().policy):null;
    server=createOwnerServer(store,{cert:ca,key:read(join(control,'tls.key'))},{
      clock:()=>now,rpcPort:0,fleetPorts:'off',controlDir:control,
      continuity:createContinuity(control,seal,store),operations,...options
    });
    await new Promise((yes,no)=>server.once('error',no).listen(port,host,yes));
  }
  function post(path,input=null,{headers={},raw=JSON.stringify(input)}={}){
    return new Promise((yes,no)=>{
      const req=request({hostname:host,port,method:'POST',path,ca,agent:false,
        headers:{'Content-Type':'application/json',Origin:policy.origin,...auth,...headers}},res=>{
        const chunks=[];
        res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>{
          try{yes({status:res.statusCode,headers:res.headers,data:JSON.parse(Buffer.concat(chunks))})}
          catch(e){no(e)}
        });
      });
      req.setTimeout(8000,()=>req.destroy(new Error('owner test timeout')));
      req.on('error',no);
      req.end(raw);
    });
  }
  async function denied(path,input=null,opts){
    const res=await post(path,input,opts);
    assert.equal(res.status,403,path);
    assert.deepEqual(res.data,{error:'denied'});
  }
  async function ok(path,input=null){
    const res=await post(path,input);
    assert.equal(res.status,200,path);
    assert.match(res.headers['cache-control'],/no-store/);
    return res.data;
  }
  let owner=original;
  async function login(signer=original){
    const challenge=await ok('/auth/challenge');
    reviewOwnerChallenge(challenge,store.read().policy,now);
    const response=await post('/auth/verify',signed(challenge,signer));
    assert.equal(response.status,200);
    owner=signer;
    auth={Cookie:response.headers['set-cookie'][0].split(';')[0],'X-Talva-CSRF':response.data.csrf};
    return {...auth};
  }
  const ask=async(action,data=null)=>{
    const c=await ok('/private/challenge',{action,data});
    assert.equal(c.action,action);
    return reviewOwnerChallenge(c,store.read().policy,now);
  };
  const confirm=c=>ok('/private/confirm',signed(c,owner));
  const act=async(action,data=null)=>confirm(await ask(action,data));
  const refuse=(action,data=null)=>denied('/private/challenge',{action,data});
  const overview=()=>ok('/private/overview');
  return {home,control,offline,sealPath,original,policy,key,start,stop,provision,post,ok,denied,
    login,ask,act,confirm,refuse,overview,state:()=>store.read(),now:()=>now,advance:ms=>{now+=ms}};
}


test('review only, independent quorum, digest and time window enforced at issue and confirm', async t=>{
  const f=await fixture(t);
  await f.start();
  await f.login();
  for(const [role,minimum,days] of [['company',3,1],['community',5,7]]){
    const {proposal}=await f.act('prepare',{asset:'TLV',treasury:role,amount:'1234',destination:id()});
    const operation=proposal.operation;
    const proofs=Array.from({length:minimum},(_,i)=>approve(f.key(role+'-'+(i+1)),role,proposal));
    await f.denied('/private/review',{operation,proofs});
    f.advance(days*86400000);
    await f.login();
    await f.refuse('review',{operation,digest:id()});
    await f.denied('/private/review',{operation,proofs:proofs.slice(1)});
    await f.denied('/private/review',{operation,proofs:proofs.map(()=>proofs[0])});
    const wrong=approve(f.original,'owner',proposal);
    await f.denied('/private/review',{operation,proofs:[wrong,...proofs.slice(1)]});
    const pending=await f.ok('/private/review',{operation,proofs});
    assert.equal(pending.data.operation,operation);
    assert.equal((await f.overview()).reviews.length,role==='company'?0:1);
    await f.confirm(pending);
    await f.denied('/private/review',{operation,proofs});
    const view=await f.overview();
    const result=view.reviews.find(x=>x.operation===operation);
    assert.equal(result.signers.length,minimum);
    assert.equal(Object.hasOwn(result,'proofs'),false);
    assert.equal(view.entries.length,0);
    assert.equal(view.releaseDesk.publicActivation,false);
  }
});

test('monthly reporting keeps currencies separate and posts corrections when recorded',async()=>{
  const {cashFlow,labSnapshot}=await import('./desk.mjs');
  const time=Date.UTC(2026,10,30),tomorrow=Date.UTC(2026,11,1);
  const entries=[
    {asset:'TLV',amount:'9000000000000000001',time,reference:'A',category:'revenue'},
    {asset:'TLV',amount:'1800000000000000001',time,reference:'B',category:'expense'},
    {asset:'GEL',amount:'1000',time,reference:'C',category:'expense'},
    {asset:'GEL',amount:'1000',time:tomorrow,reference:'D',category:'correction',reverses:'C'}
  ];
  const rows=cashFlow(entries,[{month:'2026-11',asset:'GEL',limit:'500'}]);
  assert.equal(rows.length,3);
  assert.equal(rows[0].net,'1000');
  assert.equal(rows[1].remaining,'-500');
  assert.equal(rows[2].net,'7200000000000000000');
  assert.equal(labSnapshot().state,'not configured');
  assert.equal(labSnapshot(import.meta.dirname,id()).state,'invalid');
});

test('offline syntax refuses extra fields, unsigned authority and oversized references', async t=>{
  const f=await fixture(t);
  await f.start();
  const login=await f.ok('/auth/challenge');
  assert.throws(()=>reviewOwnerChallenge({...login,sessionTag:id()},f.policy,f.now()));
  assert.throws(()=>reviewOwnerChallenge({...login,privileged:true},f.policy,f.now()));
  await f.login();
  const c=await f.ask('entry',{asset:'USD',category:'revenue',amount:'1',reference:'INV1',reverses:null});
  for(const changes of [{reference:id()},{details:'no freeform content'},{amount:1},{asset:'unknown'}]){
    assert.throws(()=>reviewOwnerChallenge({...c,data:{...c.data,...changes}},f.policy,f.now()));
  }
  await f.refuse('entry',{...c.data,reference:id()});
  await f.refuse('validator-stop');await f.refuse('sign-transfer');await f.refuse('mint');
  await f.refuse('maintenance',pause);
});

test('owner approval promotes only a signed static candidate after an isolated restore drill',async t=>{
  const f=await fixture(t);
  const canaryDir=join(f.home,'staging'),file=join(canaryDir,'candidate.json');
  mkdirSync(canaryDir,{mode:0o700});
  const artifact=canonical({message:'Staging status ready',schema:1});
  const config=canonical({audience:'staging',refreshSeconds:30});
  const plan=releasePlan(f.policy,{revision:1,commit:'4'.repeat(40)},Buffer.from(artifact),Buffer.from(config),f.now());
  const releases=[1,2,3].map(i=>approve(f.key('release-'+i),'release',plan));
  const signed={plan,releases,owner:approve(f.original,'deploy',plan)};
  const checks={backup:true,capacity:true,compatible:true,healthy:true};
  const proposal=canonical({signed,artifact,config,checks});
  writeFileSync(file,proposal,{mode:0o600,flag:'wx'});
  await f.start({canaryDir,staging:createStaging(canaryDir,file,f.policy)});
  await f.login();
  const packet=(await f.overview()).candidate;
  assert.equal(packet.state,'ready');
  await f.refuse('promote',packet.candidate);
  await f.act('backup');
  await f.refuse('promote',packet.candidate);
  await f.act('drill');
  await f.refuse('promote',{...packet.candidate,digest:id()});
  const pending=await f.ask('promote',packet.candidate);
  writeFileSync(file,proposal.replace('Staging status ready','Substitute'));
  await f.denied('/private/confirm',{nonce:pending.nonce,proof:approve(f.original,'owner',pending)});
  writeFileSync(file,proposal);
  const result=await f.act('promote',packet.candidate);
  assert.equal(result.staged.revision,1);
  const report=await f.overview();
  assert.equal(report.candidate.state,'applied');
  assert.equal(report.release.revision,1);
  await f.refuse('promote',packet.candidate);
});

test('only authenticated overview returns grouped refusal observations, separate from the ledger',async t=>{
  const f=await fixture(t);
  await f.start();
  await f.denied('/private/overview');
  await f.denied('/auth/challenge',null,{headers:{Origin:'https://other.invalid'}});
  const auth=await f.login();
  const c=await f.ask('backup');
  await f.denied('/private/confirm',signed(c,f.key('recovery-1')));
  const next=await f.ask('backup');
  const before=JSON.stringify(f.state());
  const {signals}=await f.overview();
  assert.equal(signals.security.total,3);
  assert.deepEqual(signals.security.rows.map(x=>x.code).sort(),['approval','origin','session']);
  assert.equal(signals.security.recent,3);
  assert.equal(signals.edge.total,0);
  assert.equal(JSON.stringify(f.state()),before);
  for(const value of [auth.Cookie,auth['X-Talva-CSRF'],c.nonce,next.nonce,'other.invalid',f.home]){
    assert.equal(JSON.stringify(signals).includes(value),false);
  }
  assert.equal(signals.service.active.some(x=>x.code==='session'),false);
  await f.confirm(next);
  await f.stop();
  await f.start();
  await f.login();
  assert.equal((await f.overview()).signals.security.total,0);
});

test('owner HTTPS rejects ambiguous requests, stale authority and pending actions from prior sessions',async t=>{
  const f=await fixture(t);
  await f.start();
  await f.denied('/private/challenge',{action:'backup',data:null});
  await f.denied('/private/receipts');
  await f.denied('/auth/challenge',null,{headers:{Origin:'https://127.0.0.1:1'}});
  await f.denied('/auth/challenge',null,{headers:{'Sec-Fetch-Site':'cross-site'}});
  const auth=await f.login();
  await f.denied('/private/overview',null,{headers:{Cookie:auth.Cookie+'; '+auth.Cookie}});
  await f.denied('/private/overview',null,{headers:{'X-Talva-CSRF':id()}});
  const path='/private/challenge';
  for(const raw of ['{"action":"budget","action":"backup","data":null}',
    '{"action":"backup","data":null}  ','{"action":"backup","data":null,"force":true}','{']){
    await f.denied(path,null,{raw});
  }
  await f.denied(path,{action:'backup',data:null},{headers:{'Content-Encoding':'gzip'}});
  for(const action of ['backup','drill','lockdown'])await f.refuse(action,{force:true});
  for(const action of ['review','recover','dispatch','site-trust'])await f.refuse(action);
  const c=await f.ask('backup');
  for(const patch of [{kid:id()},{origin:'https://127.0.0.1:1024'},{epoch:2},{sessionTag:null},{data:{target:'elsewhere'}}]){
    assert.throws(()=>reviewOwnerChallenge({...c,...patch},f.policy,f.now()));
  }
  await f.denied('/private/confirm',signed(c,f.key('recovery-1')));
  await f.denied('/private/confirm',signed(c,f.original));
  const expired=await f.ask('backup');
  f.advance(60000);
  await f.denied('/private/confirm',signed(expired,f.original));
  const pending=await f.ask('lockdown');
  await f.login();
  await f.denied('/private/overview',null,{headers:auth});
  await f.denied('/private/confirm',signed(pending,f.original));
  assert.equal((await f.overview()).backup.state,'empty');
  assert.equal(f.state().freeze,undefined);
});

test('signed watch scope, removal and exact monthly spending limits survive restart without RPC',async t=>{
  const f=await fixture(t);
  await f.start();
  await f.login();
  const account={scope:'company',id:id()};
  const budget={month:new Date(f.now()).toISOString().slice(0,7),asset:'GEL',limit:'900719925474099312345'};
  for(const patch of [{month:'2026-13'},{asset:'BTC'},{limit:'00'},{limit:'0'},{limit:25}]){
    await f.refuse('budget',{...budget,...patch});
  }
  await f.refuse('observe',{...account,scope:'custody'});
  await f.refuse('observe',{...account,id:'0'.repeat(64)});
  await f.act('observe',account);
  await f.refuse('observe',{...account,scope:'founder'});
  await f.refuse('unwatch',{...account,scope:'external'});
  const first=await f.ask('budget',budget);
  const second=await f.ask('budget',{...budget,limit:'3'});
  await f.confirm(first);
  await f.denied('/private/confirm',signed(second,f.original));
  await f.refuse('budget',budget);
  await f.act('entry',{category:'expense',asset:'GEL',amount:'12345',reference:'test-rent',reverses:null});
  await f.stop();
  await f.start();
  await f.denied('/private/overview');
  await f.login();
  const view=await f.overview();
  assert.deepEqual(view.accounts,[{...account,time:f.now()}]);
  assert.deepEqual(view.budgets,[{...budget,time:f.now()}]);
  assert.equal(view.cashFlow[0].remaining,'900719925474099300000');
  assert.equal(view.cashFlow[0].unit,'tetri');
  assert.equal(view.network.treasury.spendAuthorization,'not-enabled');
  assert.equal(view.releaseDesk.publicActivation,false);
  assert.equal(view.head,auditCheck(f.state()));
  await f.act('unwatch',account);
  await f.refuse('unwatch',account);
  const report=(await f.act('export')).report;
  assert.equal(report.accounts.length,0);
  assert.deepEqual(report.cashFlow,view.cashFlow);
});

test('signed backup and drill bind committed history, block replays and flag a damaged archive',async t=>{
  const f=await fixture(t);
  await f.start();
  await f.login();
  await f.refuse('drill');
  const c=await f.ask('backup');
  const result=await f.confirm(c);
  assert.equal(result.backup.state,'ready');
  await f.denied('/private/confirm',signed(c,f.original));
  f.advance(2500);
  const drill=await f.act('drill');
  assert.deepEqual(drill.backup,{state:'verified',backupAt:c.issued,drillAt:f.now(),integrity:true,count:1});
  assert.deepEqual((await f.overview()).backup,drill.backup);
  const image=join(f.control,'backups','0001.enc'),bytes=read(image);
  bytes[72]^=1;
  writeFileSync(image,bytes);
  const view=await f.overview();
  assert.equal(view.backup.state,'invalid');
  assert(view.alerts.some(a=>a.level==='danger'&&a.title==='Backup integrity'));
  await f.refuse('drill');
  await f.denied('/private/confirm',signed(await f.ask('backup'),f.original));
  assert.equal(f.state().audit.filter(r=>r.action==='backup'&&r.outcome==='accepted').length,1);
});

test('site-trust, competing revisions, resume and rollback use a separate signed local journal',async t=>{
  const f=await fixture(t);
  const {pin,journal}=f.provision();
  assert.deepEqual(JSON.parse(read(pin)),{...binding(f.policy),owner:f.policy.owner});
  f.provision('first',1);
  const head=join(journal,'pay.json'),history=join(journal,'pay.revisions');
  const emptyHead=read(head),emptyHistory=read(history);
  await f.start();
  await f.login();
  assert.equal((await f.overview()).controls.length,8);
  await f.refuse('maintenance',{...pause,site:'owner'});
  await f.refuse('maintenance',resume);
  const a=await f.ask('maintenance',pause),b=await f.ask('maintenance',pause);
  assert.equal(a.sessionTag,null);
  assert.equal((await f.confirm(a)).site.paused,true);
  assert.equal(siteGuard(journal,pin,'pay')(f.now()),true);
  assert.equal(siteGuard(journal,pin,'scan')(f.now()),false);
  await f.denied('/private/confirm',signed(b,f.original));
  assert.equal((await f.act('maintenance',resume)).site.paused,false);
  assert.equal(siteGuard(journal,pin,'pay')(f.now()),false);
  await f.stop();
  f.provision('unapproved-reset',1);
  writeFileSync(head,emptyHead);
  writeFileSync(history,emptyHistory);
  await f.start();
  await f.login();
  const view=await f.overview();
  assert.equal(view.controls,null);
  assert(view.alerts.some(a=>a.title==='Site approvals suspended'));
  await f.refuse('maintenance',pause);
});

test('lockdown survives restart until two offline recovery signatures rotate the owner and site pins',async t=>{
  const f=await fixture(t);
  const old=f.provision();
  await f.start();
  await f.login();
  await f.act('maintenance',pause);
  await f.act('backup');
  const pending=await f.ask('drill');
  const c=await f.ask('lockdown');
  const cancel=await signLockdown(f.offline,c,'CANCEL');
  assert.deepEqual(cancel,{status:1,proof:null,warning:true});
  const approved=await signLockdown(f.offline,c,'APPROVE');
  assert.equal(approved.status,0);
  assert(approved.warning&&approved.proof);
  const locked=await f.post('/private/confirm',{nonce:c.nonce,proof:approved.proof});
  assert.equal(locked.status,200);
  assert.match(locked.headers['set-cookie'][0],/Max-Age=0/);
  await f.denied('/private/confirm',signed(pending,f.original));
  await f.denied('/auth/challenge');
  await f.stop();
  await f.start();
  await f.denied('/auth/challenge');
  const next=generateKeyPairSync('ml-dsa-65').privateKey;
  const intent=recoveryIntent(f.policy,toPublic(next));
  const approvals=[1,2].map(n=>approve(f.key('recovery-'+n),'recovery',intent));
  function recover(proofs,status){
    const bundle=join(f.home,id()+'.json');
    writeFileSync(bundle,JSON.stringify({intent,proofs}),{flag:'wx',mode:0o600});
    run(['recover',f.control,f.sealPath,bundle],status);
  }
  recover(approvals,1); // live store lock
  await f.stop();
  recover([approvals[0]],1);
  recover([approvals[0],approvals[0]],1);
  recover(approvals,0);
  recover(approvals,1);
  const current=f.provision('second');
  assert.equal(JSON.parse(read(current.pin)).owner,toPublic(next));
  assert.throws(()=>siteGuard(current.journal,old.pin,'pay')(Date.now()));
  await f.start();
  assert.equal(f.state().policy.epoch,2);
  assert.deepEqual(f.state().siteHeads,{});
  await f.denied('/auth/verify',signed(await f.ok('/auth/challenge'),f.original));
  await f.login(next);
  assert.equal((await f.overview()).owner,publicID(toPublic(next)));
  await f.refuse('drill');
  assert.equal((await f.act('backup')).backup.count,2);
  assert.equal((await f.act('drill')).backup.integrity,true);
  assert.equal((await f.act('maintenance',pause)).site.revision,1);
  assert.equal(siteGuard(current.journal,current.pin,'pay')(f.now()),true);
});
