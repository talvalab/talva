import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {cometGenesisPin} from '../network-observer/observer.mjs';
import {developmentFleet,createFleet,parseFleet,withheldFees} from './fleet.mjs';
const chain='talva-devnet-1';
const hash=c=>c.repeat(64);
const genesis={chain_id:chain,app_state:{fixture:'test'}};
const config={chain,app:hash('a'),comet:cometGenesisPin(genesis)};
async function local(t,handler){
  const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  return server.address().port;
}
function fixture(t,opts={}){
  return Promise.all([
    local(t,(req,res)=>{
      assert.equal(req.url,'/v1/status');
      if(opts.down){res.writeHead(503);return res.end()}
      if(opts.large){res.writeHead(200);return res.end('"'+ 'x'.repeat(270*1024)+'"')}
      res.end(JSON.stringify({network:chain,chainId:771811,genesis:opts.wrong?hash('c'):config.app,
        height:opts.height??10,stateRoot:opts.root??hash('b'),secret:'must not be returned'}));
    }),
    local(t,(req,res)=>{
      if(opts.redirect){res.writeHead(302,{Location:'http://127.0.0.1:1/internal'});return res.end()}
      const reply=req.url==='/genesis'?{genesis:opts.cometWrong?{...genesis,app_state:{fixture:'different'}}:genesis}:{
        node_info:{network:chain,ip:'must not be returned'},
        sync_info:{latest_block_height:String(opts.cometHeight??opts.height??10),
          latest_block_hash:opts.block??hash('d'),catching_up:opts.behind??false,
          latest_block_time:new Date(Date.now()-(opts.stale?40000:0)).toISOString()}
      };
      res.end(JSON.stringify({result:reply}));
    })
  ]);
}
const pairs=all=>all.map(pair=>pair.join(':')).join(',');
test('inventory accepts only capped, unique numeric loopback port pairs',()=>{
  assert.equal(parseFleet().length,4);assert.equal(parseFleet(developmentFleet)[0].appPort,18545);
  assert.deepEqual(parseFleet('off'),[]);
  for(const value of ['','18545:18545','18545:26657,26657:18555','18545:65536','22:26657',
    'http://127.0.0.1:18545:26657',Array(9).fill('18545:26657').join(','),'18545:26657\n']){
    assert.throws(()=>parseFleet(value),undefined,value);
  }
});
test('all configured rows reconcile only matching heights and expose no endpoint URLs or payload secrets',async t=>{
  const a=await fixture(t),b=await fixture(t,{height:11,root:hash('e'),block:hash('f')});
  const check=createFleet(pairs([a,b]),{...config,primaryPort:a[0]});
  const [first,again]=await Promise.all([check(),check()]);
  assert.equal(first,again);assert.equal(await check(),first);
  assert.equal(first.state,'height-skew');
  assert.equal(first.fresh,2);
  assert.equal(first.appComparisons,0);assert.equal(first.blockComparisons,0);
  assert.equal(first.primary.label,'Node 1');assert.equal(first.independentlyVerified,false);
  assert.ok(!JSON.stringify(first).includes('must not be returned'));
  assert.ok(!JSON.stringify(first).includes('127.0.0.1'));
  assert.deepEqual(first.rows.map(row=>row.cometHeight),[10,11]);
  const matching=await createFleet(pairs([a,await fixture(t)]),config)();
  assert.equal(matching.state,'observed');assert.equal(matching.appComparisons,1);
  assert.equal(matching.blockComparisons,1);
});
test('same-height conflicts withhold fees without relabeling divergent heights',async t=>{
  const a=await fixture(t),b=await fixture(t,{root:hash('e')}),c=await fixture(t,{down:true});
  const report=await createFleet(pairs([a,b,c]),config)();
  assert.equal(report.state,'conflict');
  assert.deepEqual(report.rows.map(x=>x.state),['conflict','conflict','unavailable']);
  const result=withheldFees({state:'observed',height:10,fees:{company:'1'},pools:{companyFees:'1'},burned:'1'},report);
  assert.equal(result.fees,undefined);assert.equal(result.pools,undefined);assert.equal(result.burned,undefined);
  assert.equal(result.treasury.accruedProtocolFees,null);
  const block=await createFleet(pairs([a,await fixture(t,{block:hash('e')})]),config)();
  assert.equal(block.state,'conflict');
  assert.equal(block.blockComparisons,1);
});
test('unpinned, stale, down, invalid/redirected and incompatible sources remain explicit',async t=>{
  const all=await Promise.all([fixture(t,{stale:true}),fixture(t,{behind:true}),fixture(t,{down:true}),fixture(t,{wrong:true}),
    fixture(t,{cometWrong:true}),fixture(t,{redirect:true}),fixture(t,{large:true})]);
  const raw=pairs(all);
  const checked=await createFleet(raw,{...config,primaryPort:all[0][0]})();
  assert.equal(checked.configured,7);
  assert.equal(checked.state,'partial');assert.equal(checked.fresh,0);
  assert.deepEqual(checked.rows.map(x=>x.state),[
    'stale','behind','unavailable','wrong-app','wrong-consensus','consensus-unavailable','unavailable'
  ]);
  assert.equal(withheldFees({state:'observed',fees:{company:'1'}},checked).fees,undefined);
  assert.equal((await createFleet(raw,{...config,app:null})()).state,'unpinned');
  const only=await createFleet(pairs([all[0]]),{...config,comet:null})();
  assert.equal(only.rows[0].state,'app-only');assert.equal(only.fresh,0);
  for(const node of checked.rows){
    const marked={...checked,primary:{label:node.label,state:node.state}};
    assert.equal(withheldFees({state:'observed',fees:{company:'1'}},marked).fees,undefined);
  }
  const appOnly=await createFleet(pairs([all[0]]),{...config,comet:null,primaryPort:all[0][0]})();
  assert.equal(withheldFees({state:'observed',fees:{company:'1'}},appOnly).fees.company,'1');
});
