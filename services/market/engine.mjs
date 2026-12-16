// One ephemeral paper account per engine, against finite simulated inventory.
// No keys, network, deposits, settlement, wall clock or real price feed.
// One lot = 0.01 TLV; one tick = 0.01 TTUSD/TLV; lot × tick = 0.0001 TTUSD.
// All monetary arithmetic uses BigInt; decimal strings at the API boundary.
const MAX_OPEN = 32;
const MAX_TRADES = 64;
const MAX_ORDERS = 100_000;

function units(value, name) {
  if (typeof value !== 'string' || value.length > 10 ||
      !/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,2})?$/.test(value)) {
    throw new RangeError(`Invalid ${name}: use a positive decimal with up to two places`);
  }
  const [whole, cents = ''] = value.split('.');
  const result = BigInt(whole + cents.padEnd(2, '0'));
  if (!result) throw new RangeError(`${name} must be positive`);
  return result;
}

function decimal(value, places = 2) {
  const digits = value.toString().padStart(places + 1, '0');
  return digits.slice(0, -places) + '.' + digits.slice(-places);
}

function parse(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 4 ||
      !['side', 'type', 'price', 'quantity'].every(k => Object.hasOwn(input, k))) {
    throw new RangeError('Expected side, type, price and quantity only');
  }
  const {side, type, price, quantity} = input;
  if (side !== 'buy' && side !== 'sell') throw new RangeError('Invalid side');
  if (type !== 'limit' && type !== 'ioc') throw new RangeError('Invalid type');
  return {side, type, price: units(price, 'price'), quantity: units(quantity, 'quantity')};
}

// Stable sorting maintains arrival order within a price. No synthetic refill:
// an exhausted fixture stays exhausted until a new session is created.
function seed(direction) {
  return Array.from({length: 12}, (_, i) => ({
    price: 100n + direction * BigInt(i + 1),
    remaining: BigInt(25 + i * 10) * 100n
  }));
}

function depth(book) {
  const totals = new Map();
  for (const {price, remaining} of book) totals.set(price, (totals.get(price) ?? 0n) + remaining);
  return Array.from(totals, ([price, quantity]) => ({price: decimal(price), quantity: decimal(quantity)}));
}

function display({id, side, type, price, quantity, remaining}) {
  return {id, side, type, price: decimal(price), quantity: decimal(quantity), remaining: decimal(remaining)};
}

function receipt(order, status, cancelled = 0n) {
  return {
    simulation: true, ...display(order), status,
    filled: decimal(order.quantity - order.remaining - cancelled),
    cancelled: decimal(cancelled), notional: decimal(order.notional, 4)
  };
}

export function createMarket() {
  const bids = seed(-1n);
  const asks = seed(1n);
  const open = new Map();
  const trades = [];
  let nextOrder = 1;
  let nextTrade = 1;
  let base = 100_000n;
  let quote = 10_000_000n;

  // Derive locks from the actual book instead of maintaining a second ledger.
  function locked() {
    let baseLock = 0n, quoteLock = 0n;
    for (const order of open.values()) {
      if (order.side === 'buy') quoteLock += order.price * order.remaining;
      else baseLock += order.remaining;
    }
    return {baseLock, quoteLock};
  }

  function snapshot() {
    const {baseLock, quoteLock} = locked();
    return {
      simulation: true, pair: 'TLV/TTUSD', feeBps: 0,
      bids: depth(bids), asks: depth(asks),
      balances: {
        TLV: {available: decimal(base - baseLock), locked: decimal(baseLock)},
        TTUSD: {available: decimal(quote - quoteLock, 4), locked: decimal(quoteLock, 4)}
      },
      orders: Array.from(open.values(), display),
      trades: trades.map(t => ({...t}))
    };
  }

  function submit(input) {
    const {side, type, price, quantity} = parse(input);
    if (nextOrder > MAX_ORDERS) throw new RangeError('Paper session order limit reached');
    const buy = side === 'buy';
    const makers = buy ? asks : bids;
    const {baseLock, quoteLock} = locked();
    if (buy ? quantity * price > quote - quoteLock : quantity > base - baseLock) {
      throw new RangeError('Insufficient available paper balance at limit price');
    }

    // Plan the full fill first. Hitting our own resting order or exceeding
    // capacity rejects the entire request, never a partially mutated book.
    const plan = [];
    let remaining = quantity;
    let notional = 0n;
    for (const maker of makers) {
      if (!remaining || (buy ? maker.price > price : maker.price < price)) break;
      if (maker.id) throw new RangeError('Self-trading is disabled');
      const size = remaining < maker.remaining ? remaining : maker.remaining;
      plan.push({maker, size});
      remaining -= size;
      notional += size * maker.price;
    }
    const rest = type === 'limit' ? remaining : 0n;
    if (rest && open.size >= MAX_OPEN) throw new RangeError('Too many open paper orders');

    const order = {id: 'o' + nextOrder++, side, type, price, quantity, remaining: rest, notional};
    const filled = quantity - remaining;
    base += buy ? filled : -filled;
    quote += buy ? -notional : notional;
    for (const {maker, size} of plan) {
      maker.remaining -= size;
      if (!maker.remaining) makers.shift();
      trades.unshift({
        id: 't' + nextTrade++, orderId: order.id, side,
        price: decimal(maker.price), quantity: decimal(size)
      });
    }
    if (trades.length > MAX_TRADES) trades.length = MAX_TRADES;
    if (rest) {
      open.set(order.id, order);
      const book = buy ? bids : asks;
      book.push(order);
      book.sort((a,b) => a.price === b.price ? 0 : (a.price > b.price) === buy ? -1 : 1);
    }
    let status = 'filled';
    if (rest) status = filled ? 'partial' : 'open';
    else if (remaining) status = filled ? 'partial_expired' : 'expired';
    return {...snapshot(), receipt: receipt(order, status, remaining - rest)};
  }

  function cancel(id) {
    const order = open.get(id);
    if (!order) throw new RangeError('Unknown open paper order');
    const book = order.side === 'buy' ? bids : asks;
    book.splice(book.indexOf(order), 1);
    open.delete(id);
    return {...snapshot(), receipt: receipt({...order, remaining: 0n}, 'cancelled', order.remaining)};
  }

  return Object.freeze({snapshot, submit, cancel});
}
