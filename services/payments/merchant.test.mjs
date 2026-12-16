import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import {Merchant,receive,parse,link} from './index.mjs';

const p={id:'1'.repeat(64),genesis:'2'.repeat(64),token:'0x'+'3'.repeat(40),payer:'4'.repeat(64),recipient:'5'.repeat(64),amount:'123',expiry:10};
const r={txId:'6'.repeat(64),height:8,sender:p.payer,to:p.token,value:'0',kind:'evm-call',status:'success',
 logs:[{address:p.token,topics:['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',...['4','5'].map(x=>'0x'+'0'.repeat(24)+x.repeat(40))],data:'0x'+'7b'.padStart(64,'0')}]};
const evidence={genesis:p.genesis,head:9,receipt:r};
test('canonical links and exact final receipt; refuse double credit and replays',()=>{
 const m=new Merchant();
 assert.equal(parse(link(p)).id,p.id);
 assert.throws(()=>parse(link(p)+'&expiry=10'));
 assert.equal(m.open(p,7).state,'pending');
 assert.equal(m.open(p,7).state,'pending');
 assert.throws(()=>m.open({...p,amount:'456'},7));
 for(const bad of [{height:7},{sender:p.recipient},{to:p.recipient},{logs:[]},{status:'pending'},{logs:[{...r.logs[0],data:'0x00'}]}])
   assert.throws(()=>m.settle(p.id,{...evidence,receipt:{...r,...bad}}));
 assert.throws(()=>m.settle(p.id,{...evidence,genesis:p.id}));
 for(let i=0;i<2;i++)assert.equal(m.settle(p.id,evidence).state,'finalized');
 m.open({...p,id:p.genesis},7);
 assert.throws(()=>m.settle(p.genesis,evidence));
 assert.equal(m.get(p.genesis).state,'pending');
 assert.equal(m.settle(p.genesis,{genesis:p.genesis,head:11}).state,'failed');
 m.close();
});
test('lost acknowledgement, retry, receiver rollback and replay defense',async()=>{
 const m=new Merchant(),db=new DatabaseSync(':memory:');
 m.open(p,7);m.settle(p.id,evidence);
 const {privateKey,publicKey}=generateKeyPairSync('ml-dsa-65');
 db.exec('CREATE TABLE credits(amount TEXT)');
 const effect=(db,x)=>{db.prepare('INSERT INTO credits VALUES(?)').run(x.request.amount);};
 let packet;
 await assert.rejects(m.deliver(privateKey,msg=>{
   packet=msg;
   assert.throws(()=>receive(db,publicKey,msg,(db,x)=>{effect(db,x);throw Error('rollback');},0));
   receive(db,publicKey,msg,effect,0);
   throw Error('transport');
 },0));
 assert.throws(()=>receive(db,publicKey,packet,effect,61000));
 assert.throws(()=>receive(db,publicKey,{...packet,body:packet.body+' '},effect,0));
 assert.equal(await m.deliver(privateKey,null,999),false);
 assert.equal(await m.deliver(privateKey,msg=>receive(db,publicKey,msg,effect,1000),1000),true);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM credits').get().n,1);
 assert.equal(await m.deliver(privateKey,null,10000),false);
 m.close();db.close();
});
