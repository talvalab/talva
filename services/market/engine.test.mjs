import test from 'node:test';
import assert from 'node:assert/strict';
import {createMarket} from './engine.mjs';

const order = (side='buy', type='limit', price='1', quantity='1') => ({side, type, price, quantity});
const raw = n => BigInt(n.replace('.', ''));

test('paper sessions are deterministic, JSON-safe, isolated and not mutable via a snapshot', () => {
  const a = createMarket(), b = createMarket();
  const s = a.snapshot();
  assert.equal(s.simulation, true);
  assert.equal(s.pair, 'TLV/TTUSD');
  assert.equal(s.feeBps, 0);
  assert.deepEqual(s, JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(s.bids[0], {price:'0.99', quantity:'25.00'});
  assert.deepEqual(s.asks[0], {price:'1.01', quantity:'25.00'});
  const o = a.submit(order());
  assert.throws(() => b.cancel(o.receipt.id), /Unknown/);
  assert.deepEqual(s, b.snapshot());
  o.bids[0].price = '0.01';
  o.orders[0].remaining = '1000';
  o.balances.TTUSD.locked = '0';
  assert.deepEqual(a.snapshot(), (() => { b.submit(order()); return b.snapshot(); })());
});

test('price priority, better execution than limit, partial bid lock, cancellation and replay', () => {
  const m = createMarket();
  const s = m.submit(order('buy','limit','1.02','100'));
  assert.deepEqual(s.receipt, {
    simulation:true, id:'o1', side:'buy', type:'limit', price:'1.02', quantity:'100.00',
    filled:'60.00', remaining:'40.00', cancelled:'0.00', status:'partial', notional:'60.9500'
  });
  assert.equal(s.asks[0].price, '1.03');
  assert.deepEqual(s.trades.map(t=>t.price), ['1.02','1.01']); // newest first
  assert.deepEqual(s.bids[0], {price:'1.02', quantity:'40.00'});
  assert.deepEqual(s.balances.TLV, {available:'1060.00', locked:'0.00'});
  assert.deepEqual(s.balances.TTUSD, {available:'898.2500', locked:'40.8000'});
  const c = m.cancel('o1');
  assert.equal(c.receipt.status, 'cancelled');
  assert.equal(c.receipt.cancelled, '40.00');
  assert.equal(c.receipt.filled, '60.00');
  assert.equal(c.receipt.remaining, '0.00');
  assert.equal(c.receipt.notional, '60.9500');
  assert.deepEqual(c.balances.TTUSD, {available:'939.0500', locked:'0.0000'});
  assert.throws(() => m.cancel('o1'), /Unknown/);
  assert.deepEqual(m.snapshot().balances, c.balances);
});

test('IOC cannot exceed its cap, rest, replenish inventory or reserve unfilled amounts', () => {
  const m = createMarket();
  const s = m.submit(order('buy','ioc','1.01','30'));
  assert.equal(s.receipt.status,'partial_expired');
  assert.equal(s.receipt.filled,'25.00');
  assert.equal(s.receipt.cancelled,'5.00');
  assert.equal(s.receipt.remaining,'0.00');
  assert.deepEqual(s.orders, []);
  assert.deepEqual(s.balances.TTUSD, {available:'974.7500', locked:'0.0000'});
  const before = m.snapshot();
  const c = m.submit(order('buy','ioc','1.01'));
  assert.equal(c.receipt.status,'expired');
  assert.deepEqual(m.snapshot(), before);
  assert.throws(() => m.cancel(s.receipt.id), /Unknown/);
});

test('sell IOC uses a price floor, partially filled sell limit locks only remaining base', () => {
  const m = createMarket();
  const s = m.submit(order('sell','ioc','0.99','26'));
  assert.equal(s.receipt.notional,'24.7500');
  assert.equal(s.receipt.cancelled,'1.00');
  const p = m.submit(order('sell','limit','0.98','40'));
  assert.equal(p.receipt.filled, '35.00');
  assert.deepEqual(p.asks[0], {price:'0.98',quantity:'5.00'});
  assert.deepEqual(p.balances.TLV, {available:'935.00', locked:'5.00'});
  assert.deepEqual(p.balances.TTUSD, {available:'1059.0500', locked:'0.0000'});
  assert.throws(() => m.submit(order('sell','limit','1','935.01')), /Insufficient/);
  assert.deepEqual(m.cancel(p.receipt.id).balances.TLV, {available:'940.00', locked:'0.00'});
});

test('minimum tick × lot precision and full fill update both sides without rounding', () => {
  const m = createMarket();
  const s = m.submit(order('sell','limit','0.01','0.01'));
  assert.equal(s.receipt.status,'filled');
  assert.equal(s.receipt.notional,'0.0099');
  assert.equal(s.bids[0].quantity,'24.99');
  const b = m.submit(order('buy','ioc','1.01','0.01'));
  assert.equal(b.receipt.notional,'0.0101');
  assert.equal(b.balances.TTUSD.available,'999.9998');
  assert.equal(b.balances.TLV.available,'1000.00');
  assert.deepEqual(b.orders, []);
});

test('same-price orders aggregate in depth but keep arrival order and independent locks', () => {
  const m = createMarket();
  m.submit(order('buy','limit','0.99','4'));
  const s = m.submit(order('buy','limit','0.99','6'));
  assert.deepEqual(s.orders.map(o=>o.id), ['o1','o2']);
  assert.equal(s.bids[0].quantity,'35.00');
  assert.equal(s.balances.TTUSD.locked, '9.9000');
  const c = m.cancel('o2');
  assert.equal(c.bids[0].quantity,'29.00');
  assert.equal(c.balances.TTUSD.locked,'3.9600');
  // Older synthetic liquidity at 0.99 executes before the later resting bid.
  const t = m.submit(order('sell','ioc','0.99','25'));
  assert.equal(t.bids[0].quantity, '4.00');
  assert.equal(t.orders[0].remaining, '4.00');
});

test('self-trade protection rejects the whole order even after eligible better fills', () => {
  const m = createMarket();
  m.submit(order('sell','limit','1.02','1'));
  const before = m.snapshot();
  assert.throws(() => m.submit(order('buy','ioc','1.02','61')), /Self-trading/);
  assert.deepEqual(m.snapshot(), before);
  assert.equal(m.submit(order('buy','limit','1.01','25')).receipt.id, 'o2');
});

test('invalid decimal, extra keys, side, type, overspending and cancellation fail atomically', () => {
  const m = createMarket();
  m.submit(order('buy','limit','1','1000'));
  const before = m.snapshot();
  for (const amount of [undefined, null, {}, 1, true, '00.01','+1','-1','1e1','1.000','1.', '.1',
    '0','0.00',' 1','1 ','1\n','10000000','9'.repeat(10000)]) {
    for (const key of ['price','quantity']) {
      assert.throws(() => m.submit({...order(), [key]:amount}), /Invalid|positive/);
    }
  }
  for (const input of [null, [], '1', order('BUY'), order('sell','market'),
    {side:'buy',type:'ioc',quantity:'1'}, {...order(), pair:'BTC/USD'}]) {
    assert.throws(() => m.submit(input), RangeError);
  }
  assert.throws(() => m.submit(order('buy','ioc','1.01','0.01')), /Insufficient/);
  for (const id of ['seed', 'o0', 'o999', null, {}, 1]) assert.throws(() => m.cancel(id), /Unknown/);
  assert.deepEqual(m.snapshot(), before);
});

test('book and tape stay bounded; a cancellation frees capacity', () => {
  const m = createMarket();
  for (let i=0; i<32; i++) m.submit(order());
  const before = m.snapshot();
  assert.throws(() => m.submit(order('buy','limit','1.01','26')), /Too many/);
  assert.deepEqual(m.snapshot(), before);
  m.cancel('o1');
  assert.equal(m.submit(order()).orders.length, 32);
  for (let i=0; i<70; i++) m.submit(order('buy','ioc','1.01','0.01'));
  const s = m.snapshot();
  assert.equal(s.trades.length,64);
  assert.equal(s.trades[0].id,'t70');
  assert.equal(s.trades.at(-1).id,'t7');
  s.trades[0].quantity='0.00';
  assert.equal(m.snapshot().trades[0].quantity,'0.01');
});

test('mixed action replay independently reconciles each fill, lock, balance and spread', () => {
  const m = createMarket();
  let base=100000n, quote=10000000n, state=m.snapshot(), seed=141;
  const rand = n => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) % n);
  let fills=0;
  for (let i=0; i<600; i++) {
    const cancel = state.orders.length && rand(3)===0;
    const cents = 85+rand(31);
    const input = order(rand(19)%2?'buy':'sell',rand(17)%2?'limit':'ioc',
      String(cents).replace(/^(\d?)(\d{2})$/, (_,a,b)=>(a||'0')+'.'+b),String(1+rand(90)));
    let result;
    try {
      result = cancel ? m.cancel(state.orders[rand(state.orders.length)].id) : m.submit(input);
    } catch (e) {
      assert.match(e.message,/Self-trading|Insufficient|Too many/);
      assert.deepEqual(m.snapshot(),state);
      continue;
    }
    state=m.snapshot();
    const r=result.receipt;
    assert.equal(raw(r.quantity), raw(r.filled)+raw(r.cancelled)+raw(r.remaining));
    if (!cancel) {
      const delta = r.side==='buy'?1n:-1n;
      const matched = state.trades.filter(t=>t.orderId===r.id);
      fills+=matched.length;
      let total=0n, size=0n;
      for (const t of matched) {
        assert.ok((raw(t.price)-raw(r.price))*delta<=0n);
        total+=raw(t.quantity)*raw(t.price);
        size+=raw(t.quantity);
      }
      assert.equal(raw(r.notional),total);
      assert.equal(raw(r.filled),size);
      base+=delta*size;
      quote-=delta*total;
    }
    const {TLV,TTUSD}=state.balances;
    assert.ok(raw(TLV.available)>=0n && raw(TTUSD.available)>=0n);
    assert.equal(raw(TLV.available)+raw(TLV.locked),base);
    assert.equal(raw(TTUSD.available)+raw(TTUSD.locked),quote);
    let b=0n,q=0n;
    for (const o of state.orders) {
      if (o.side==='sell') b+=raw(o.remaining);
      else q+=raw(o.price)*raw(o.remaining);
    }
    assert.equal(raw(TLV.locked),b);
    assert.equal(raw(TTUSD.locked),q);
    if (state.asks.length && state.bids.length) assert.ok(raw(state.bids[0].price)<raw(state.asks[0].price));
  }
  assert.ok(fills>=20);
});
