import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateKey,generateKeyPairSync} from 'node:crypto';
import {request} from 'node:https';
import {createServer} from 'node:net';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {approve,threshold,canonical,id,recoveryIntent,rotateOwner,toPublic,validatePolicy} from './policy.mjs';
import {loadState,propose,reviewTransfer,auditCheck} from './ledger.mjs';
import {createOwnerServer} from './server.mjs';
import {dimensioned} from './network.mjs';
import {releasePlan,validatePlan,promote,activeStatus,quorumAfterRemoval} from '../deploy-agent/agent.mjs';

const temp=mkdtempSync(tmpdir()+'/talva-owner-');
after(()=>rmSync(temp,{recursive:true,force:true}));
const dir=temp+'/fixture',state=dir+'/control';
const sock=createServer();
await new Promise(r=>sock.listen(0,'127.0.0.1',r));
const port=sock.address().port;
await new Promise(r=>sock.close(r));
execFileSync(process.execPath,[fileURLToPath(new URL('./cli.mjs',import.meta.url)),'dev-init',dir,String(port)]);
const read=name=>readFileSync(dir+'/'+name);
const key=name=>createPrivateKey({key:read('offline/'+name+'.pem'),passphrase:read('offline/dev-unlock.bin')});
const policy=JSON.parse(read('offline/policy.json')), seal=read('seal.bin');
const owner=key('owner');
const proofs=(role,n,payload)=>Array.from({length:n},(_,i)=>approve(key(role+'-'+(i+1)),role,payload));

test('disjoint roles, no classical downgrade, offline 2/3 rotation, epoch and signature binding',()=>{
  assert.throws(()=>validatePolicy({...policy,owner:policy.company[0]}));
  assert.throws(()=>toPublic(generateKeyPairSync('ed25519').publicKey));
  const replacement=toPublic(generateKeyPairSync('ml-dsa-65').publicKey);
  const intent=recoveryIntent(policy,replacement),p=proofs('recovery',2,intent);
  assert.throws(()=>rotateOwner(policy,intent,[p[0],p[0]]));
  assert.throws(()=>rotateOwner(policy,intent,p,intent.expires));
  const rotated=rotateOwner(policy,intent,p);
  assert.equal(rotated.owner,replacement);
  assert.equal(rotated.epoch,2);
  assert.throws(()=>rotateOwner(rotated,intent,p));
  assert.throws(()=>threshold('owner',intent,p,policy.recovery,2));
});
test('threshold reviews enforce delay, independent signatures and immutable proposal',()=>{
  for (const [treasury,n,days] of [['company',3,1],['community',5,7]]) {
    const proposal=propose(policy,{nonce:id(),data:{treasury,asset:'TLV',amount:'100',destination:id()}},Date.now());
    const p=proofs(treasury,n,proposal),at=proposal.notBefore;
    assert.equal(at-proposal.created,days*86400000);
    assert.throws(()=>reviewTransfer(policy,proposal,p,at-1));
    assert.throws(()=>reviewTransfer(policy,proposal,p.slice(1),at));
    assert.throws(()=>reviewTransfer(policy,{...proposal,amount:'101'},p,at));
    assert.throws(()=>reviewTransfer(policy,proposal,p,proposal.expires));
    assert.equal(reviewTransfer(policy,proposal,p,at).length,n);
  }
});
test('validated RPC diagnostics preserve large integers and reject cross-network or incomplete status',()=>{
  const s={network:policy.chainId,chainId:771811,genesis:id(),height:10,stateRoot:id(),supply:'99999999999999999999',
    burned:'1',fees:{company:'9999999999999999999',rewards:'0',ecosystem:'0',burn:'1'}};
  assert.equal(dimensioned(s,s.network).splitTotal,'10000000000000000000');
  assert.throws(()=>dimensioned(s,'other'));
  assert.throws(()=>dimensioned({...s,fees:{}},s.network));
});
test('HTTPS shell, origin, auth, replay, CSRF, step-up ledger, checkpoint, timeout, sealed state',async t=>{
  const store=loadState(state,seal);
  assert.throws(()=>loadState(state,seal));
  let now=Date.now();
  const ca=read('control/tls.crt');
  const server=createOwnerServer(store,{cert:ca,key:read('control/tls.key')},{rpcPort:0,clock:()=>now});
  await new Promise(r=>server.listen(port,'127.0.0.1',r));
  t.after(()=>{server.closeAllConnections(); server.close()});
  let auth={};
  const fetchLocal=(path,input=null,extra={},method='POST')=>new Promise((resolve,reject)=>{
    const headers={Origin:policy.origin,'Content-Type':'application/json',...auth,...extra};
    const req=request({hostname:'127.0.0.1',port,ca,method,path,headers,agent:false},res=>{
      let raw='';res.setEncoding('utf8');res.on('data',x=>raw+=x);
      res.on('end',()=>resolve({code:res.statusCode,headers:res.headers,data:method==='POST'?JSON.parse(raw):raw}));
    });
    req.on('error',reject);req.end(method==='POST'?JSON.stringify(input):undefined);
  });
  for(const path of ['/','/console.js','/console.css','/talva.css']){
    const r=await fetchLocal(path,null,{},'GET');assert.equal(r.code,200,path);assert.match(r.headers['cache-control'],/no-store/);
  }
  assert.equal((await fetchLocal('/private/overview')).code,403);
  assert.equal((await fetchLocal('/auth/challenge',null,{Origin:'https://other.invalid'})).code,403);
  const challenge=async()=> (await fetchLocal('/auth/challenge')).data;
  const signed=(c,k=owner)=>({nonce:c.nonce,proof:approve(k,'owner',c)});
  const login=c=>fetchLocal('/auth/verify',c);
  assert.equal((await login(signed(await challenge(),key('release-1')))).code,403);
  const stale=signed(await challenge());now+=60000;
  assert.equal((await login(stale)).code,403);
  const once=signed(await challenge()),session=await login(once);
  assert.equal(session.code,200);
  assert.equal((await login(once)).code,403);
  const cookie=session.headers['set-cookie'][0];assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
  auth={Cookie:cookie.split(';')[0],'X-Talva-CSRF':session.data.csrf};
  assert.equal((await fetchLocal('/private/overview',null,{'X-Talva-CSRF':'bad'})).code,403);
  const initial = await fetchLocal('/private/overview');
  assert.match(initial.data.network.source,/unavailable/);
  assert.deepEqual(initial.data.nodes.rows.map(row=>row.state),Array(4).fill('unpinned'));
  assert.equal(initial.data.nodes.independentlyVerified,false);
  assert.equal((await fetchLocal('/private/overview',{nodes:'http://127.0.0.1:1'})).code,403);
  const ask=(action,data=null)=>fetchLocal('/private/challenge',{action,data});
  const apply=c=>fetchLocal('/private/confirm',signed(c));
  assert.equal((await ask('dispatch')).code,403);
  const entry={asset:'GEL',amount:'99999999999999999999',reference:'sale',category:'revenue',reverses:null};
  const c=(await ask('entry',entry)).data;
  assert.equal((await apply(c)).code,200);
  assert.equal((await apply(c)).code,403);
  assert.equal((await ask('entry',entry)).code,403);
  const correction={...entry,category:'correction',reference:'void',reverses:'sale'};
  assert.equal((await apply((await ask('entry',correction)).data)).code,200);
  const ck=(await apply((await ask('checkpoint')).data)).data.checkpoint;
  threshold('owner',ck.challenge,[ck.proof],[policy.owner],1);
  const report=(await apply((await ask('export')).data)).data.report;
  assert.equal(report.totals[0].net,'0');
  assert.equal(report.totals[0].denomination,'tetri');
  assert.deepEqual(report.entries.map(e=>e.denomination),['tetri','tetri']);
  assert.equal(report.checkpoints.length,1);
  assert.equal(auditCheck(report),auditCheck(store.read()));
  report.audit[0].time++;assert.throws(()=>auditCheck(report));
  const staleSession=auth;
  const reauth=async()=>{
    const r=await login(signed(await challenge()));
    auth={Cookie:r.headers['set-cookie'][0].split(';')[0],'X-Talva-CSRF':r.data.csrf};
  };
  await reauth();
  assert.equal((await fetchLocal('/private/overview',null,staleSession)).code,403);
  assert.equal((await apply((await ask('logout-all')).data)).code,200);
  assert.equal((await fetchLocal('/private/overview')).code,403);
  await reauth();
  now+=300000;
  assert.equal((await fetchLocal('/private/overview')).code,403);
  store.close();
  const reopened=loadState(state,seal);assert.equal(reopened.read().entries.length,2);reopened.close();
  const bytes=read('control/state.enc');assert.equal(bytes.includes('sale'),false);
  bytes[30]^=1;writeFileSync(state+'/state.enc',bytes);assert.throws(()=>loadState(state,seal));
});
test('canary verifies exact staging target, artifact, preflight, release + owner, expiration and replay',()=>{
  const bytes=x=>Buffer.from(canonical(x)),a=bytes({schema:1,message:'Healthy'}),c=bytes({audience:'staging',refreshSeconds:30});
  const plan=releasePlan(policy,{commit:'1'.repeat(40),revision:1},a,c);
  const signed={plan,releases:proofs('release',3,plan),owner:approve(owner,'deploy',plan)};
  assert.throws(()=>validatePlan(policy,signed,a,c,plan.expires));
  assert.throws(()=>validatePlan(policy,{...signed,plan:{...plan,target:'production'}},a,c));
  assert.throws(()=>validatePlan(policy,{...signed,releases:signed.releases.slice(1)},a,c));
  assert.throws(()=>validatePlan(policy,{...signed,owner:approve(owner,'owner',plan)},a,c));
  assert.throws(()=>validatePlan(policy,signed,bytes({schema:1,message:'Changed'}),c));
  const checks={healthy:true,backup:true,compatible:true,capacity:true};
  assert.throws(()=>promote(temp,policy,signed,a,c,{...checks,healthy:false}));
  assert.equal(promote(temp,policy,signed,a,c,checks).revision,1);
  assert.equal(activeStatus(temp,policy).data.message,'Healthy');
  assert.throws(()=>promote(temp,policy,signed,a,c,checks));
});
test('quorum must remain strictly above two thirds of original total power',()=>{
  const nodes=['A','B','C','D'].map(name=>({name,online:true,power:'5'}));
  assert.equal(quorumAfterRemoval(nodes,['A']).remaining,'15');
  assert.throws(()=>quorumAfterRemoval(nodes.slice(1),['B']));
  assert.throws(()=>quorumAfterRemoval(nodes,['B','C']));
});
test('fee reconciliation floors individually and detects omissions and inconsistent company pool',async()=>{
  const {feeReview}=await import('./network.mjs');
  const a=id(),b=id();
  const r={[a]:{txId:a,height:1,fee:'29'},[b]:{txId:b,height:2,fee:'39'}};
  const s={height:2,pools:{companyFees:'5',ecosystemFees:'5'},burned:'5',
    fees:{company:'5',ecosystem:'5',burn:'5',rewards:'53'},splitTotal:'68'};
  assert.equal(feeReview(s,r).matches,true);
  assert.equal(feeReview(s,{[a]:r[a]}).matches,false);
  assert.equal(feeReview({...s,pools:{...s.pools,companyFees:'6'}},r).matches,false);
  assert.throws(()=>feeReview({...s,height:1},r));
});
