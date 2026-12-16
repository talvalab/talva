// Display and preview only. Quantities and prices are hundredths, totals are ten-thousandths.
// Never use binary floating point for a ticket, balance or fill; only chart coordinates.
export function units(text,places=2) {
  if(typeof text!=='string'|| !/^(?:0|[1-9][0-9]{0,15})(?:\.[0-9]+)?$/.test(text)) throw Error('Invalid amount')
  const [whole,fraction='']=text.split('.')
  if(fraction.length>places) throw Error('Precision')
  return BigInt(whole+fraction.padEnd(places,'0'))
}
export function decimal(value,places=2) {
  if(value<0n) return '-'+decimal(-value,places)
  const s=value.toString().padStart(places+1,'0')
  return s.slice(0,-places)+'.'+s.slice(-places)
}

export const sample={
  pair:'TLV/TTUSD', account:null,simulation:true, feeBps:0, orders:[], trades:[], balances:null,
  asks:['50','82','63','105','300'].map((quantity,i)=>({price:decimal(101n+BigInt(i)),quantity})),
  bids:['47','80','119','90','212'].map((quantity,i)=>({price:decimal(99n-BigInt(i)),quantity}))
}
export function checkSnapshot(s) {
  if(s?.simulation!==true||s.pair!=='TLV/TTUSD'||s.feeBps!==0||
    !(s.account==null || (typeof s.account==='string'&&s.account.length>0))) throw Error('Unexpected market')
  for(const rows of [s.asks,s.bids,s.orders,s.trades]){
    if(!Array.isArray(rows)) throw Error('Missing market data')
    for(const r of rows) if(units(r.price)<=0n || units(r.quantity)<=0n) throw Error('Empty quote')
  }
  if(s.account) for(const asset of ['TLV','TTUSD']) for(const field of ['available','locked']) {
    units(s.balances[asset][field], asset==='TLV'?2:4)
  }
  return s
}

export function preview(s,{side,type,price,quantity}){
  if(!['buy','sell'].includes(side)||!['limit','ioc'].includes(type)) throw Error('Invalid order')
  const p=units(price), q=units(quantity)
  if(p<=0n||q<=0n||p>999999999n||q>999999999n) throw Error('Amount must be positive')
  let remaining=q, total=0n, selfTrade=false
  const buy=side==='buy'
  for(const level of buy?s.asks:s.bids) {
    const levelPrice=units(level.price)
    if(!remaining||(buy?levelPrice>p:levelPrice<p)) break
    const size=units(level.quantity)
    const fill=size<remaining?size:remaining
    const own=s.orders.filter(o=>o.side!==side&&units(o.price)===levelPrice)
      .reduce((sum,o)=>sum+units(o.remaining),0n)
    if(fill>size-own) selfTrade=true
    total+=fill*levelPrice
    remaining-=fill
  }
  const locked=type==='ioc'?0n:remaining
  return {selfTrade,full:locked>0n&&s.orders.length>=32,notional:decimal(p*q,4), filled:decimal(q-remaining), total:decimal(total,4),
    resting:decimal(locked), expires:decimal(remaining-locked),
    sufficient:!s.account || (buy?units(s.balances.TTUSD.available,4)>=p*q:units(s.balances.TLV.available)>=q)}
}

// Cumulative depth levels. The two half charts share a vertical scale.
export function depth({bids,asks}){
  const series=rows=>{
    let sum=0n
    return rows.map(({price,quantity})=>({price:units(price),sum:sum+=units(quantity)}))
  }
  const left=series(bids), right=series(asks)
  const peak=[...left,...right].reduce((m,d)=>d.sum>m?d.sum:m,0n)
  return {left,right,peak}
}
