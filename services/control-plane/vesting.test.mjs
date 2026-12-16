import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {vestingPreview,previewFromBytes} from './vesting.mjs';

const read=name=>readFileSync(new URL('../../economics/policy/'+name,import.meta.url),'utf8');
const text=read('tlv.json').replaceAll('\r\n','\n');

test('the checked-in proposal agrees with public allocation and digest evidence without using fixture dates',()=>{
  const a=vestingPreview();
  const evidence=JSON.parse(read('genesis.dev.json'));
  assert.equal(a.state,'preview');
  assert.equal(a.live,false);
  assert.equal(a.policyId,'talva-economics-v1-proposed');
  assert.equal(a.policySha256,evidence.policy_sha256);
  assert.equal(a.cliffMonths,12);
  assert.equal(a.months,48);
  assert.deepEqual(a.grants.map(g=>g.role),['founder','company']);
  for(const g of a.grants){
    assert.equal(g.bps,1000);
    assert.equal(g.revocable,false);
    assert.equal(g.allocationAtlv,evidence.restricted_atlv[g.role]);
    assert.equal(g.schedule.length,49);
    assert.equal(g.schedule.slice(12).length,evidence.vesting_anniversaries.length);
  }
  const json=JSON.stringify(a);
  for(const secret of [evidence.launch,'dev-only:','recipients','address','timestamp','stateRoot','account','privateKey']){
    assert.ok(!json.includes(secret));
  }
});

test('cumulative integer vesting respects the cliff, rounding, annual milestones and conservation',()=>{
  const total=100000000n*10n**18n;
  const a=vestingPreview();
  assert.equal(a.grants.length,2);
  for(const {schedule} of a.grants){
    let sum=0n;
    for(const [i,row] of schedule.entries()){
      assert.equal(row.month,i);
      const vested=BigInt(row.vestedAtlv);
      assert.equal(vested+BigInt(row.lockedAtlv),total);
      assert.ok(BigInt(row.incrementAtlv)>=0n);
      sum+=BigInt(row.incrementAtlv);
      assert.equal(sum,vested);
      if(i<12)assert.equal(vested,0n);
      else assert.ok(48n*vested<=total*BigInt(i)&&total*BigInt(i)<48n*(vested+1n));
    }
    assert.equal(schedule[12].incrementAtlv,'25000000000000000000000000');
    assert.equal(schedule[13].incrementAtlv,'2083333333333333333333333');
    assert.equal(schedule[15].incrementAtlv,'2083333333333333333333334');
    assert.equal(BigInt(schedule[24].vestedAtlv),total/2n);
    assert.equal(BigInt(schedule[36].vestedAtlv),total*3n/4n);
    assert.equal(schedule[48].lockedAtlv,'0');
    assert.equal(sum,total);
  }
});

test('both supported line endings match, independent calls do not retain client changes',()=>{
  const lf=previewFromBytes(Buffer.from(text));
  const crlf=previewFromBytes(Buffer.from(text.replaceAll('\n','\r\n')));
  assert.deepEqual(lf,crlf);
  lf.grants[0].schedule[0].vestedAtlv='777';
  assert.deepEqual(vestingPreview(),crlf);
});

test('unsupported allocations, cadence, duplicate fields, malformed or oversized input fail closed',()=>{
  for(const input of [
    Buffer.from(text.replace('"founder": 1000','"founder": 900')),
    Buffer.from(text.replace('"months": 48','"months": 50')),
    Buffer.from(text.replace('cliff_months','cliff')),
    Buffer.from(text.replace('false','true')),
    Buffer.from(text.replace('{','{"symbol":"TLV",')),
    Buffer.from('\ufeff'+text),Buffer.from(text+' '),Buffer.from([0xff]),
    Buffer.from('DO_NOT_ECHO_INVALID_PROPOSALS'),Buffer.alloc(16*1024+1),null
  ]){
    const a=previewFromBytes(input);
    assert.deepEqual(Object.keys(a).sort(),['grants','live','source','state']);
    assert.equal(a.state,'withheld');
    assert.equal(a.live,false);
    assert.deepEqual(a.grants,[]);
    assert.ok(!JSON.stringify(a).includes('DO_NOT_ECHO'));
  }
});
