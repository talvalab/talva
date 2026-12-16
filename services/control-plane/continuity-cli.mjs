// One-shot offline rehearsal. No caller-supplied paths, keys, network or restore target.
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {approve, binding, canonical, id, newPolicy, publicID, sha, threshold, toPublic} from './policy.mjs';
import {audit, loadState} from './ledger.mjs';
import {createContinuity} from './continuity.mjs';

function rehearse() {
  process.umask(0o077);
  const owner=generateKeyPairSync('ml-dsa-65').privateKey;
  const group=n=>Array.from({length:n},()=>toPublic(generateKeyPairSync('ml-dsa-65').publicKey));
  const policy=newPolicy({owner:toPublic(owner),company:group(5),community:group(9),release:group(5),recovery:group(3)});
  const seal=randomBytes(32);
  const root=mkdtempSync(join(realpathSync(tmpdir()),'talva-continuity-'));
  let store;
  try {
    store=loadState(root,seal,policy);
    const service=createContinuity(root,seal,store);
    // Verify one disposable ML-DSA signature per action. Session and HTTPS tests
    // belong to the server suite. No console session or network listener exists here.
    function exercise(action){
      const now=Date.now(), kid=publicID(policy.owner);
      const challenge={...binding(policy),action,kid,nonce:id(),issued:now,expires:now+60000,sessionTag:id(),data:null};
      threshold('owner',challenge,[approve(owner,'owner',challenge)],[policy.owner],1);
      const result=store.change(draft=>{
        const status=service[action](now);
        audit(draft,action,'accepted',now,sha(canonical(challenge)),kid);
        return status;
      });
      assert.deepEqual(service.status(),result);
      return result;
    }
    assert.equal(exercise('backup').state,'ready');
    store.change(draft=>audit(draft,'local-rehearsal','recorded'));
    const auditBefore=store.read().audit;
    const status=exercise('drill');
    assert.equal(status.integrity,true);
    assert.deepEqual(store.read().audit.slice(0,-1),auditBefore);
    assert(!readFileSync(join(root,'backups','0001.enc')).equals(readFileSync(join(root,'state.enc'))));
    store.close();
    store=loadState(root,seal);
    assert.deepEqual(createContinuity(root,seal,store).status(),status);
    return {mode:'disposable development rehearsal',...status,liveHistoryPreserved:true,reopened:true};
  } finally {
    try {store?.close()} finally {
      seal.fill(0);
      rmSync(root,{recursive:true,force:true});
    }
  }
}

if(process.argv.length!==3 || process.argv[2]!=='--disposable'){
  console.error('Usage: node services/control-plane/continuity-cli.mjs --disposable');
  process.exitCode=2;
} else {
  try {console.log(JSON.stringify(rehearse()))}
  catch {
    console.error('Development rehearsal failed. Check POSIX permissions, runtime, local storage and clock.');
    process.exitCode=1;
  }
}
