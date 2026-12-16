import test from 'node:test'
import assert from 'node:assert/strict'
import {address} from '../../../packages/sdk/index.ts'
import {allocation,amount,breakEven,distribute,format,makePlan,MAX_PLAN,parsePlan,verifyAddresses} from './model.mjs'
import {newJob,settleRound,meetsTarget} from './work.mjs'

const [a,b,c]=['1','2','3'].map(x=>address(x.repeat(64)))
const rows=values=>values.map((value,i)=>({address:[a,b,c][i],value}))
const tlv=10n**18n

test('formats all allowed amounts without rounding into a float',()=>{
  for(const s of ['1','0.000000000000000001','0.00000000001','12.3','98.123456789012345678',format(MAX_PLAN)])
    assert.equal(format(amount(s)),s)
  for(const v of ['1e2','0','-1',' 2','01','0.0000000000000000001','1.2.3','+5','1,22',6])
    assert.throws(()=>amount(v))
  assert.throws(()=>allocation('equal','100',rows(['',''])),/allows up to/)
})

test('equal, exact, percent and work policies conserve every atlv',()=>{
  assert.deepEqual(allocation('equal','6',rows(['','',''])).shares,[2n*tlv,2n*tlv,2n*tlv])
  assert.equal(allocation('exact','',rows(['6','0.000000000000000002'])).total,6n*tlv+2n)
  const values=['50','30','20']
  for(const mode of ['percent','work'])
    assert.deepEqual(allocation(mode,'12',rows(values)).shares,[6n*tlv,36n*tlv/10n,24n*tlv/10n])
  assert.deepEqual(allocation('work','9',rows(['38','34','26'])).shares,
    [3489795918367346939n,3122448979591836735n,2387755102040816326n])
  for(const values of [['10','89'],['50','50.001'],['50','51']])
    assert.throws(()=>allocation('percent','12',rows(values)))
  for(const v of ['0','1.0','001','-1','1000000000000'])
    assert.throws(()=>allocation('work','12',rows(['1',v])))
})

test('largest remainders break ties by address and reject dust too small to split',()=>{
  assert.deepEqual(distribute(5n,[1n,1n,1n],[c,b,a]),[1n,2n,2n])
  assert.deepEqual(distribute(5n,[1n,1n,1n],[a,c,b]),[2n,1n,2n])
  assert.throws(()=>distribute(2n,[1n,1n,1n],[a,b,c]))
  for(let size=2;size<=8;size++){
    const roster=Array.from({length:size},(_,i)=>address(String(i+1).repeat(64)))
    for(let j=1;j<=120;j++){
      const weights=roster.map((_,i)=>BigInt((j*117+i*31)%98+1))
      const sum=weights.reduce((n,w)=>n+w)
      const total=MAX_PLAN-BigInt(j)
      const shares=distribute(total,weights,roster)
      assert.equal(shares.reduce((n,w)=>n+w),total)
      shares.forEach((n,i)=>assert.ok(n===total*weights[i]/sum||n===total*weights[i]/sum+1n))
    }
  }
})

test('rejects a duplicate full address or EVM handle, reserved handles and wrong checksums',async()=>{
  await verifyAddresses([a,b,c])
  for(const invalid of [[a],[a,a],[a,address('f'.repeat(24)+'1'.repeat(40))],
    [a,address('0'.repeat(64))],[a,b.slice(0,-1)+'0'],[a,'tlv1'+b.slice(7)],Array(9).fill(a)])
    await assert.rejects(verifyAddresses(invalid))
})

test('canonical unsigned plans bind amounts, fee, total and network',async()=>{
  const plan=await makePlan('equal','9',rows(['','','']))
  const text=JSON.stringify(plan)
  assert.deepEqual(await parsePlan(text+'\r\n'),plan)
  for(const s of [text+' ',text.replace('devnet-1','devnet-2'),text.replace('5000000','5000001'),
    text.replace('900000','800000'),text.replace('300000','400000'),text.replace('{','{"extra":1,'),
    text.replace('{','{"totalAtlv":"1",')]) await assert.rejects(parsePlan(s))
})

test('round costs and optional scenario round up expenses and round down income',()=>{
  const fields={watts:'200',hours:'10',tariff:'0.25',other:'0.1',price:'0.2'}
  assert.deepEqual(breakEven(6n*tlv,fields),{cost:600000n,threshold:100000n,net:600000n})
  assert.equal(breakEven(2n*tlv,fields).net,-200000n)
  assert.deepEqual(breakEven(3n*tlv,{...fields,other:'',price:''}),{cost:500000n,threshold:166667n,net:null})
  assert.equal(breakEven(1n,{...fields,watts:'0.001',hours:'0.001',tariff:'0.000001',other:''}).cost,1n)
  assert.throws(()=>breakEven(6n*tlv,{...fields,other:'-1'}))
  assert.throws(()=>breakEven(0n,fields))
})

const genesis='a'.repeat(64),round='b'.repeat(64)
const {job,commitment}=await newJob(genesis,round,'9',8,[a,b,c])
const proofs=[[112],[165,256],[17,110,406]]
const encode=(work=proofs,j=job)=>JSON.stringify({job:j,proofs:work})
test('SHA-256 proofs bind the roster, budget and job and pay only accepted work',async()=>{
  assert.equal(commitment,'5043d3deffdf2b8ed13ce7a2694c9d9ee358002260d88b9950ccb55b3abe997e')
  const r=await settleRound(encode()+'\n',commitment)
  assert.equal(r.count,6)
  assert.deepEqual(r.plan,await makePlan('exact','',rows(['1.5','3','4.5'])))
  assert.equal((await settleRound(encode([[112],[],[17]]),commitment)).rows.length,2)
  for(const bits of [8,12,24]){
    const target=2**(24-bits)
    assert.ok(meetsTarget((target-1).toString(16).padStart(6,'0'),bits))
    assert.ok(!meetsTarget(target.toString(16).padStart(6,'0'),bits))
  }
})

test('an independently kept worker report identifies an omitted valid share',async()=>{
  const report=JSON.stringify({commitment,address:b,nonces:[165,256]})
  const result=await settleRound(encode(),commitment,report+'\n')
  assert.deepEqual(result.inclusion,{address:b,matched:2,accepted:2})
  const shortened=encode([[112],[165],[17,110,406]])
  assert.equal((await settleRound(shortened,commitment)).count,5)
  await assert.rejects(settleRound(shortened,commitment,report),/missing.*nonce 256/)
  await assert.rejects(settleRound(encode(),commitment,report.replace('256','0')),/Invalid proof/)
  await assert.rejects(settleRound(encode(),commitment,report.replace('256','165')),/distinct/)
  await assert.rejects(settleRound(encode(),commitment,report.replace(commitment,genesis)),/different job/)
})

test('work verification fails on duplicates, substitutions, insufficient workers and a different pinned job',async()=>{
  for(const changes of [{addresses:[b,a,c]},{bits:9},{bits:7},{bits:25},{network:'other'},
    {genesis:round},{totalAtlv:'1000'},{round:genesis}])
    await assert.rejects(settleRound(encode(proofs,{...job,...changes}),commitment))
  for(const p of [[[112,112],[165],[]],[[112],[0],[]],[[],[],[17]],[[112],[17],[]],[[112],[-1],[17]],
    [[112],[0.1],[17]],[[112],[165]],[[112],[],Array.from({length:4096},(_,i)=>i)]])
    await assert.rejects(settleRound(encode(p),commitment))
  await assert.rejects(settleRound(encode(),genesis))
  await assert.rejects(settleRound(encode().replace('{','{"proofs":null,'),commitment))
  await assert.rejects(settleRound(' '.repeat(150001),commitment))
})
