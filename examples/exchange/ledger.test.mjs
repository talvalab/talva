import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {credit,reconcile} from './ledger.mjs';

const expected={genesis:'a'.repeat(64),txId:'b'.repeat(64),recipient:'c'.repeat(64),value:'10'};
const observed={txId:expected.txId,sender:'e'.repeat(64),to:expected.recipient,kind:'transfer',status:'success',value:'10',height:4};
test('stable credit is once even after another process opens the database', t=>{
  const work=mkdtempSync(join(tmpdir(),'talva-reconcile-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const db=join(work,'deposits.sqlite');
  const item=reconcile(expected,[observed,{...observed}]);
  assert.equal(credit(db,item),true);
  assert.equal(credit(db,item),false);
  assert.throws(()=>credit(db,{...item,amount:'11'}),/disagree/);
});
test('receiver, exact amount, kind, success and finalized height must agree',()=>{
  for(const other of [{to:'d'.repeat(64)},{value:'11'},{height:5},{status:'reverted'},{kind:'evm-call'}])
    assert.throws(()=>reconcile(expected,[observed,{...observed,...other}]));
});
