import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {approve,binding,canonical,id,newPolicy,publicID,sha,toPublic} from './policy.mjs';
import {siteGuard,siteNames,siteOperations,validateMaintenance,writeSiteTrust} from './operations.mjs';

const pair=()=>generateKeyPairSync('ml-dsa-65');
const publicKeys=length=>Array.from({length},()=>toPublic(pair().publicKey));
const owner=pair().privateKey;
const policy=newPolicy({owner:toPublic(owner),recovery:publicKeys(3),company:publicKeys(5),community:publicKeys(9),release:publicKeys(5)});
const now=1_800_000_000_000;
const pause={site:'pay',mode:'pause',durationSeconds:300,expectedRevision:0};
const resume={site:'pay',mode:'resume',durationSeconds:0,expectedRevision:1};
function signed(data,overrides={},key=owner,domain='owner'){
  const challenge={...binding(policy),kid:publicID(policy.owner),action:'maintenance',sessionTag:null,
    issued:now,expires:now+60000,nonce:id(),data,...overrides};
  return {challenge,proof:approve(key,domain,challenge)};
}
function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'talva-maintenance-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const trust=join(home,'pin.json'),dir=join(home,'sites');
  writeSiteTrust(trust,policy);
  const ops=siteOperations(dir,policy,{create:true});
  return {home,dir,trust,ops,head:join(dir,'pay.json'),log:join(dir,'pay.revisions')};
}

test('only exact company site commands with a bounded duration and revision are accepted',()=>{
  for(const site of siteNames){
    for(const durationSeconds of [60,3600])validateMaintenance({...pause,site,durationSeconds});
    validateMaintenance({...resume,site});
  }
  for(const change of [
    {site:'owner'},{site:'rpc'},{site:'../scan'},{site:'constructor'},{site:'*'},{site:['pay']},
    {mode:'halt'},{mode:'resume'},{note:'operator'},...[-1,0,59,60.25,3601,'300'].map(durationSeconds=>({durationSeconds})),
    ...[-1,0.1,4096,'0'].map(expectedRevision=>({expectedRevision}))
  ])assert.throws(()=>validateMaintenance({...pause,...change}));
  assert.throws(()=>validateMaintenance(null));
});

test('a fresh owner approval covers the entire challenge and contains no session token',t=>{
  const {ops,trust}=fixture(t);
  const pin=JSON.parse(readFileSync(trust));
  assert.deepEqual(pin,{...binding(policy),owner:policy.owner});
  const valid=signed(pause);
  for(const change of [
    {action:'login'},{service:'other'},{origin:'https://127.0.0.1:10443'},{chainId:'talva-devnet-2'},
    {environment:'production'},{instance:id()},{epoch:2},{version:2},{kid:id()},{algorithm:'other'},
    {sessionTag:id()},{nonce:''},{expires:now+60001},{issued:now+1,expires:now+60001},{extra:'field'}
  ])assert.throws(()=>ops.publish(signed(pause,change),now));
  assert.throws(()=>ops.publish(signed(pause,{},pair().privateKey),now));
  assert.throws(()=>ops.publish(signed(pause,{},owner,'release'),now));
  assert.throws(()=>ops.publish({...valid,challenge:{...valid.challenge,data:{...pause,site:'scan'}}},now));
  assert.throws(()=>ops.publish({...valid,private:'discard'},now));
  assert.throws(()=>ops.publish(valid,now+60000));
  assert.ok(ops.status(now).every(s=>s.revision===0&&!s.paused));
  assert.equal(ops.publish(valid,now+59999).until,now+300000);
});

test('pause and signed resume survive restarts and reject stale competing proofs',t=>{
  const {ops,dir,trust}=fixture(t);
  const a=signed(pause),b=signed(pause),guard=siteGuard(dir,trust,'pay');
  const next=signed(resume);
  assert.equal(guard(now),false);
  ops.validate(pause,now);
  assert.throws(()=>ops.validate({...resume,expectedRevision:0},now));
  assert.deepEqual(ops.publish(a,now),{site:'pay',revision:1,paused:true,until:now+300000});
  assert.equal(guard(now),true);
  assert.equal(siteGuard(dir,trust,'scan')(now),false);
  const restart=siteOperations(dir,policy);
  for(const command of [a,b,signed({...pause,expectedRevision:1})])assert.throws(()=>restart.publish(command,now));
  assert.deepEqual(restart.publish(next,now+1),{site:'pay',revision:2,paused:false,until:null});
  assert.equal(guard(now+1),false);
  assert.equal(siteGuard(dir,trust,'pay')(now+2),false);
  assert.throws(()=>siteOperations(dir,policy).publish(next,now+2));
  assert.equal(ops.status(now+2).find(s=>s.site==='pay').revision,2);
});

test('expiry uses the issue time, preserves the revision and permits a fresh pause',t=>{
  const {ops,dir,trust}=fixture(t);
  const guard=siteGuard(dir,trust,'pay');
  const command=signed({...pause,durationSeconds:60});
  ops.publish(command,now+59999);
  assert.equal(guard(now+59999),true);
  assert.equal(guard(now+60000),false);
  assert.throws(()=>ops.validate(resume,now+60000));
  const out=ops.publish(signed({...pause,expectedRevision:1},{issued:now+60000,expires:now+120000}),now+60000);
  assert.equal(out.revision,2);
  assert.equal(out.until,now+360000);
});

test('a missing installation or a new owner epoch cannot silently reset a configured site',t=>{
  const {ops,dir,home,trust}=fixture(t);
  assert.throws(()=>siteOperations(join(home,'missing'),policy));
  assert.throws(()=>siteOperations(dir,policy,{create:true}));
  assert.throws(()=>writeSiteTrust(trust,policy));
  assert.throws(()=>siteGuard(dir,trust,'../pay'));
  ops.publish(signed(pause),now);
  for(const override of [{owner:toPublic(pair().publicKey)},{epoch:2},{instance:id()}]){
    const pin=join(home,id());
    writeSiteTrust(pin,{...policy,...override});
    assert.throws(()=>siteGuard(dir,pin,'pay')(now));
    assert.throws(()=>siteOperations(dir,{...policy,...override}).status(now));
  }
});

test('a stale head, truncated journal, live rollback or recomputed digest with a forged command is rejected',t=>{
  const {ops,dir,trust,head,log}=fixture(t);
  const guard=siteGuard(dir,trust,'pay');
  ops.publish(signed(pause),now);
  const first=readFileSync(head),rows=readFileSync(log,'utf8');
  ops.publish(signed(resume),now);
  assert.equal(guard(now),false);
  const good=readFileSync(head);
  writeFileSync(head,first);
  assert.throws(()=>siteGuard(dir,trust,'pay')(now));
  writeFileSync(head,good);
  writeFileSync(log,rows);
  assert.throws(()=>siteOperations(dir,policy).status(now));
  writeFileSync(head,first);
  assert.throws(()=>guard(now));
  const {command}=JSON.parse(good);
  command.challenge.data={...pause,expectedRevision:1};
  const forged=rows+sha(canonical(command))+'\n';
  writeFileSync(head,canonical({root:sha(forged),command}));
  writeFileSync(log,forged);
  assert.throws(()=>siteGuard(dir,trust,'pay')(now));
  assert.equal(siteGuard(dir,trust,'network')(now),false);
});
