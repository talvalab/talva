import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes} from 'node:crypto';
import {chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {id, newPolicy, publicID, toPublic} from './policy.mjs';
import {audit, loadState} from './ledger.mjs';
import {createContinuity} from './continuity.mjs';

const key=()=>toPublic(generateKeyPairSync('ml-dsa-65').publicKey);
const group=n=>Array.from({length:n},key);
const roles={owner:key(),company:group(5),community:group(9),release:group(5),recovery:group(3)};
const invalid={state:'invalid',backupAt:null,drillAt:null,integrity:false,count:0};
const file=p=>readFileSync(p);
const mode=p=>lstatSync(p).mode&0o777;
function fixture(t) {
  const root=mkdtempSync(join(realpathSync(tmpdir()),'talva-continuity-test-'));
  const seal=randomBytes(32);
  const store=loadState(root,seal,newPolicy(roles));
  t.after(()=>{store.close();seal.fill(0);rmSync(root,{recursive:true,force:true})});
  const local=createContinuity(root,seal,store);
  const archive=join(root,'backups'), image=join(archive,'0001.enc'), record=join(archive,'0001.json');
  const live=join(root,'state.enc');
  const start=Date.now();
  // Model only the server's post-authorization callback. No use of live signer files.
  const accept=(action,at=start)=>store.change(draft=>{
    const out=local[action](at);
    audit(draft,action,'accepted',at,id(),publicID(draft.policy.owner));
    return out;
  });
  const blocked=()=>{
    assert.deepEqual(local.status(),invalid);
    assert.throws(()=>accept('drill',start+100));
    assert.throws(()=>accept('backup',start+100));
  };
  return {root,seal,store,local,archive,image,record,live,start,accept,blocked};
}

test('only sealed state plus authenticated metadata, strict permissions and no private status fields',t=>{
  const {root,seal,store,local,archive,image,record,live,start,accept}=fixture(t);
  assert.deepEqual(local.status(),{state:'empty',backupAt:null,drillAt:null,integrity:null,count:0});
  assert.throws(()=>accept('drill'));
  const marker='private-'+id();
  store.change(s=>{s.entries.push({reference:marker});audit(s,'local-test','created')});
  writeFileSync(join(root,'tls.key'),marker,{flag:'wx',mode:0o600});
  const before=file(live);
  const out=accept('backup');
  assert.deepEqual(out,{state:'ready',backupAt:start,drillAt:null,integrity:null,count:1});
  assert.deepEqual(local.status(),out);
  assert.deepEqual(readdirSync(archive).sort(),['0001.enc','0001.json']);
  assert.deepEqual(file(image),before);
  assert.equal(mode(archive),0o700);
  for(const name of [image,record]){
    assert.equal(mode(name),0o600);
    assert.equal(lstatSync(name).nlink,1);
    for(const value of [seal,seal.toString('hex'),seal.toString('base64'),marker,store.read().policy.owner]){
      assert.equal(file(name).includes(value),false);
    }
  }
  assert.equal(file(join(root,'tls.key')).toString(),marker);
});

test('latest isolated drill survives reopen, preserves later rows, next backup resets verification',t=>{
  const {root,seal,store,local,archive,image,live,start,accept}=fixture(t);
  accept('backup');
  const first=file(image);
  store.change(s=>audit(s,'test-event','created'));
  const before=store.read();
  const result=accept('drill',start+1);
  assert.deepEqual(result,{state:'verified',backupAt:start,drillAt:start+1,integrity:true,count:1});
  assert.deepEqual(createContinuity(root,seal,store).status(),result);
  assert.deepEqual(store.read().audit.slice(0,-1),before.audit);
  assert.deepEqual(file(image),first);
  const second=file(live);
  assert.deepEqual(accept('backup',start+2),{state:'ready',backupAt:start+2,drillAt:null,integrity:null,count:2});
  assert.deepEqual(file(join(archive,'0003.enc')),second);
  assert.deepEqual(file(image),first);
  assert.throws(()=>accept('drill',start+1));
  assert.equal(accept('drill',start+3).drillAt,start+3);
  assert.equal(accept('drill',start+4).drillAt,start+4);
  assert.equal(local.status().count,2);
  assert(!readdirSync(root).some(name=>name.startsWith('.restore-')));
});

test('disk snapshot must decrypt and equal the committed in-memory state',t=>{
  const {root,store,local,live,accept}=fixture(t);
  const stale=file(live);
  store.change(d=>audit(d,'test-event','written'));
  const current=file(live);
  writeFileSync(live,stale);
  assert.throws(()=>accept('backup'));
  writeFileSync(live,current);
  const wrong=createContinuity(root,randomBytes(32),store);
  assert.throws(()=>wrong.backup());
  assert.equal(local.status().state,'empty');
  assert(!readdirSync(root).some(name=>name.startsWith('.restore-')));
  assert.deepEqual(file(live),current);
  accept('backup');
  assert.deepEqual(wrong.status(),invalid);
  assert.throws(()=>wrong.drill());
});

test('updated policy requires new backup before another successful drill',t=>{
  const {store,local,start,accept}=fixture(t);
  accept('backup');
  accept('drill',start+1);
  store.change(s=>{
    s.policy={...s.policy,owner:key(),epoch:2};
    audit(s,'owner-rotation','accepted',start+2);
  });
  assert.deepEqual(local.status(),invalid);
  assert.throws(()=>accept('drill',start+3));
  assert.equal(accept('backup',start+4).count,2);
  assert.equal(accept('drill',start+5).integrity,true);
  assert.equal(local.status().state,'verified');
});

for(const [name,change] of [
  ['flipped ciphertext',({image})=>{const b=file(image);b[33]^=1;writeFileSync(image,b)}],
  ['forged creation time',({record})=>{const r=JSON.parse(file(record));r.at++;writeFileSync(record,JSON.stringify(r))}],
  ['forged drill tag',({archive})=>{
    const path=join(archive,'0002.json'), r=JSON.parse(file(path));r.tag=id();writeFileSync(path,JSON.stringify(r));
  }],
  ['truncated journal',({archive})=>unlinkSync(join(archive,'0002.json'))],
  ['missing archive',({root,archive})=>renameSync(archive,join(root,'moved'))],
  ['unexpected record',({archive})=>writeFileSync(join(archive,'0003.json'),'{}',{mode:0o600})],
  ['hard-linked snapshot',({root,image})=>linkSync(image,join(root,'alias'))],
  ['world-readable snapshot',({image})=>chmodSync(image,0o644)],
  ['group-readable archive',({archive})=>chmodSync(archive,0o750)],
  ['symlinked metadata',({root,record})=>{
    const target=join(root,'external');renameSync(record,target);symlinkSync(target,record);
  }]
])test('invalid archive blocks actions after '+name,t=>{
  const f=fixture(t);
  f.accept('backup');
  f.accept('drill',f.start+1);
  const before=file(f.live);
  change(f);
  f.blocked();
  assert.deepEqual(file(f.live),before);
});

test('preexisting symlink cannot redirect the backup or overwrite another file',t=>{
  const {root,archive,blocked}=fixture(t);
  const elsewhere=join(root,'elsewhere');
  mkdirSync(elsewhere,{mode:0o700});
  symlinkSync(elsewhere,archive,'dir');
  blocked();
  assert.deepEqual(readdirSync(elsewhere),[]);
});

test('crash between archive write and audit commit leaves explicit invalid status',t=>{
  const {store,local,start,blocked}=fixture(t);
  assert.throws(()=>store.change(()=>{
    local.backup(start);
    throw Error('simulated interrupted commit');
  }),/interrupted/);
  blocked();
});

test('mismatched approval row never completes an interrupted drill',t=>{
  const {store,local,start,accept,blocked}=fixture(t);
  accept('backup');
  store.change(d=>{
    local.drill(start+1);
    audit(d,'drill','accepted',start+2,id(),publicID(d.policy.owner));
  });
  blocked();
});

test('CLI runs with a fresh temporary store and refuses caller destinations',()=>{
  const script=join(import.meta.dirname,'continuity-cli.mjs');
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:20000});
  for(const args of [[],['--restore'],['--disposable','--dir','/tmp']]){
    const r=run(...args);
    assert.equal(r.status,2);
    assert.equal(r.stdout,'');
  }
  const result=run('--disposable');
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.integrity,true);
  assert.equal(report.liveHistoryPreserved,true);
  assert.equal(report.reopened,true);
});
