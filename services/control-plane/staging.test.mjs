import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {chmodSync,linkSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {approve,canonical,id,newPolicy,sha,toPublic} from './policy.mjs';
import {releasePlan} from '../deploy-agent/agent.mjs';
import {createStaging,readStagingStatus,validatePromotion} from './staging.mjs';

const key=()=>generateKeyPairSync('ml-dsa-65').privateKey;
const pub=length=>Array.from({length},()=>toPublic(key()));
const owner=key(),release=Array.from({length:5},key);
const policy=newPolicy({owner:toPublic(owner),release:release.map(toPublic),recovery:pub(3),company:pub(5),community:pub(9)});
const now=1800000000000;
const posix={skip:typeof process.geteuid!=='function'?'Requires POSIX file ownership and no-follow semantics':false};
function sign(plan){
  const releases=release.slice(0,3).map(k=>approve(k,'release',plan));
  return {plan,releases,owner:approve(owner,'deploy',plan)};
}
function candidate(revision=1,{issued=now,artifact=canonical({schema:1,message:'Staging ready'}),
  config=canonical({audience:'staging',refreshSeconds:15}),custom={}}={}){
  const plan=releasePlan(policy,{commit:'a'.repeat(40),revision},artifact,config,issued);
  return {signed:sign({...plan,...custom}),artifact,config,
    checks:{backup:true,capacity:true,compatible:true,healthy:true}};
}
const write=(path,text)=>writeFileSync(path,text,{mode:0o600});
function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'talva-staging-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const dir=join(home,'canary'),file=join(dir,'candidate.json'),active=join(dir,'active.json');
  mkdirSync(dir,{mode:0o700});
  const open=()=>createStaging(dir,file,policy);
  const service=open();
  const load=b=>{write(file,canonical(b));return service.status(now)};
  return {home,dir,file,active,open,service,load};
}

test('the additional owner approval binds exact public metadata with no path or executable fields',()=>{
  const {commit,revision,expires,operation,artifactDigest,configDigest}=candidate().signed.plan;
  const data={digest:id(),commit,revision,expires,operation,artifactDigest,configDigest};
  validatePromotion(data);
  for(const changes of [{digest:'A'.repeat(64)},{commit:id()},{revision:0},{revision:1.5},{expires:-1},
    {operation:null},{artifactDigest:1},{configDigest:''},{url:'http://127.0.0.1'},{path:'active.json'}])
    assert.throws(()=>validatePromotion({...data,...changes}));
  assert.deepEqual(createStaging(null,null,policy).status(now),{state:'unavailable'});
  assert.deepEqual(createStaging('relative','candidate.json',policy).status(now),{state:'invalid'});
});

test('limited candidate summary, signed promotion and applied receipts remain verifiable after restart and expiry',posix,t=>{
  const {dir,service,load,open}=fixture(t);
  assert.deepEqual(service.status(now),{state:'unavailable'});
  const b=candidate(),{plan}=b.signed;
  const data={digest:sha(canonical(b)),commit:plan.commit,revision:1,expires:now+300000,operation:plan.operation,
    artifactDigest:sha(b.artifact),configDigest:sha(b.config)};
  assert.deepEqual(load(b),{state:'ready',candidate:data});
  assert.throws(()=>service.publish({...data,commit:'b'.repeat(40)},now));
  assert.deepEqual(service.publish(data,now),{revision:1});
  assert.deepEqual(open().status(now+3600000),{state:'applied',candidate:data});
  assert.deepEqual(readStagingStatus(dir,policy,now+3600000),
    {revision:1,data:JSON.parse(b.artifact),cfg:JSON.parse(b.config)});
  assert.throws(()=>open().publish(data,now+1));
  assert.throws(()=>readStagingStatus(dir,{...policy,epoch:2},now));
  assert.equal(load(candidate(1)).state,'invalid');
  assert.equal(load(candidate(2,{custom:{operation:plan.operation}})).state,'invalid');
  const second=load(candidate(2)).candidate;
  assert.deepEqual(open().publish(second,now),{revision:2});
  assert.equal(open().status(now).state,'applied');
  assert.equal(load(b).state,'invalid');
});

test('no release, deployment, plan, time or preflight bypass, even with a fresh extra review',posix,t=>{
  const {service,load}=fixture(t);
  const b=candidate(),{signed,checks}=b,{plan,releases}=signed;
  const data=load(b).candidate;
  for(const bad of [
    {...b,signed:{...signed,releases:releases.slice(1)}},
    {...b,signed:{...signed,releases:[releases[0],releases[0],releases[1]]}},
    {...b,signed:{...signed,owner:approve(owner,'owner',plan)}},
    {...b,signed:{...signed,owner:approve(release[3],'deploy',plan)}},
    {...b,artifact:canonical({schema:1,message:'Changed'})},{...b,config:b.config+' '},
    {...b,extra:true},{...b,checks:{...checks,auto:true}},
    ...Object.keys(checks).map(key=>({...b,checks:{...checks,[key]:false}})),
    candidate(1,{issued:now+1}),candidate(1,{issued:now-300000}),
    candidate(1,{custom:{target:'production'}}),candidate(1,{custom:{resource:'validator'}}),
    candidate(1,{custom:{epoch:2}}),candidate(1,{artifact:canonical({schema:1,message:'<script>'})}),
    candidate(1,{config:canonical({audience:'staging',refreshSeconds:1})})
  ]){
    assert.deepEqual(load(bad),{state:'invalid'});
    assert.throws(()=>service.publish(data,now));
  }
  load(b);
  assert.throws(()=>service.publish(data,now+300000));
  assert.deepEqual(service.status(now+300000),{state:'invalid'});
  assert.equal(load(candidate(1)).state,'ready');
  assert.throws(()=>service.publish(data,now),'a different valid bundle cannot replace a reviewed one');
});

test('malformed, oversized, shared, linked or loose files cannot select a canary payload',posix,t=>{
  const {home,dir,file,service,load}=fixture(t);
  const b=candidate(),bytes=canonical(b);
  for(const raw of [bytes+'\n','{'+'"checks":{},'+bytes.slice(1),'x'.repeat(49153)]){
    write(file,raw);
    assert.deepEqual(service.status(now),{state:'invalid'});
  }
  const data=load(b).candidate;
  const bad=()=>{assert.deepEqual(service.status(now),{state:'invalid'});assert.throws(()=>service.publish(data,now))};
  chmodSync(file,0o644);bad();chmodSync(file,0o600);
  chmodSync(dir,0o755);bad();chmodSync(dir,0o700);
  const other=join(home,'second.json');
  linkSync(file,other);bad();unlinkSync(other);
  renameSync(file,other);symlinkSync(other,file);bad();unlinkSync(file);
  renameSync(other,file);
  const mirror=join(home,'mirror');
  symlinkSync(dir,mirror);
  assert.equal(createStaging(mirror,join(mirror,'candidate.json'),policy).status(now).state,'invalid');
  assert.equal(createStaging(dir,join(mirror,'candidate.json'),policy).status(now).state,'invalid');
  assert.equal(createStaging(dir,join(dir,'active.json'),policy).status(now).state,'invalid');
  symlinkSync(home,join(dir,'receipts'));bad();unlinkSync(join(dir,'receipts'));
  symlinkSync(file,join(dir,'active.json'));bad();unlinkSync(join(dir,'active.json'));
  write(join(dir,'rollout.lock'),'');bad();
});

test('a lost or rolled back active file, a damaged receipt or a half-applied operation blocks further work',posix,t=>{
  const {dir,active,service,open,load}=fixture(t);
  const first=load(candidate(1)).candidate;
  service.publish(first,now);
  const old=readFileSync(active);
  const second=load(candidate(2)).candidate;
  service.publish(second,now);
  const latest=readFileSync(active);
  const next=load(candidate(3)).candidate;
  const bad=()=>{
    assert.equal(open().status(now).state,'invalid');
    assert.throws(()=>open().publish(next,now));
    assert.throws(()=>readStagingStatus(dir,policy,now));
  };
  write(active,old);bad();
  unlinkSync(active);bad();
  write(active,latest);
  const auth=join(dir,'receipts',second.operation+'.authorized');
  const receipt=join(dir,'receipts',second.operation+'.applied');
  const authorization=readFileSync(auth);
  write(auth,'{}');bad();
  write(auth,authorization);
  unlinkSync(receipt);bad();
  unlinkSync(auth);
  write(active,old);
  assert.equal(service.status(now).state,'invalid','the running monitor remembers the observed history');
});
