// Pure integer accounting, shared by the browser and the work-round verifier.
// Recipient values exclude the single contract call's sender-paid gas charge.
export const NETWORK='talva-devnet-1'
export const MAX_FEE='5000000'
export const GRANT=100n*10n**18n
export const MAX_PLAN=GRANT-10100000n // keep room for registration, deployment and call
const check=(ok,msg)=>{if(!ok)throw Error(msg)}

export function amount(s,digits=18){
  check(typeof s==='string'&&s.length<=38&&/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(s),'Enter a decimal amount without signs or separators.')
  const [whole,fraction='']=s.split('.')
  check(fraction.length<=digits,'Use at most '+digits+' decimal places.')
  const n=BigInt(whole+fraction.padEnd(digits,'0'))
  check(n>0n,'Each value must be positive.')
  return n
}
export function format(n,digits=18){
  const s=BigInt(n).toString().padStart(digits+1,'0')
  const fraction=s.slice(-digits).replace(/0+$/,'')
  return s.slice(0,-digits)+(fraction?'.'+fraction:'')
}
// Prices are entered by the user. Return a conservative break-even at
// millionths of a lari, rounding cost and break-even up, revenue down.
export function breakEven(reward,{watts,hours,tariff,other,price}){
  check(typeof reward==='bigint'&&reward>0n,'Choose a worker with a positive allocation.')
  const up=(a,b)=>(a+b-1n)/b
  const money=s=>/^0(?:\.0{1,6})?$/.test(s)?0n:amount(s,6)
  const energy=up(amount(watts,3)*amount(hours,3)*money(tariff),1000000000n)
  const cost=energy+money(other||'0')
  const threshold=up(cost*10n**18n,reward)
  const net=price===''?null:reward*money(price)/(10n**18n)-cost
  return {cost,threshold,net}
}
export async function digest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function verifyAddresses(addresses){
  check(addresses.length>=2&&addresses.length<=8,'Choose 2 to 8 recipients.')
  const handles=new Set()
  for(const [index,a] of addresses.entries()){
    const label='Recipient '+(index+1)
    check(typeof a==='string'&&/^tlvdev1[a-f0-9]{74}$/.test(a),label+' needs a full TLV devnet address.')
    check((await digest(a.slice(0,71))).slice(0,10)===a.slice(71),label+' has an invalid checksum.')
    const handle=a.slice(31,71)
    check(BigInt('0x'+handle)>65535n,label+' has a reserved handle.')
    check(!handles.has(handle),'Use a distinct address for each recipient.')
    handles.add(handle)
  }
}

// Largest fractional remainders receive one atomic unit each. Ties use
// the full address, never user-supplied ordering or floating-point math.
export function distribute(total,weights,addresses){
  check(typeof total==='bigint'&&total>0n&&weights.length===addresses.length&&
    weights.length>=2&&weights.length<=8&&weights.every(w=>typeof w==='bigint'&&w>0n),'Invalid amounts or weights.')
  const sum=weights.reduce((a,b)=>a+b,0n)
  const shares=weights.map(w=>total*w/sum)
  let left=total-shares.reduce((a,b)=>a+b,0n)
  const order=weights.map((w,i)=>({i,rem:total*w%sum,key:addresses[i]}))
    .sort((a,b)=>a.rem===b.rem?(a.key<b.key?-1:a.key>b.key?1:0):a.rem>b.rem?-1:1)
  for(const {i} of order){
    if(left===0n) break
    shares[i]++
    left--
  }
  check(shares.every(n=>n>0n),'Increase the total. Each recipient needs at least 1 atlv.')
  return shares
}
export function allocation(mode,budget,rows){
  const addresses=rows.map(x=>x.address)
  let weights
  switch(mode){
    case 'equal':weights=rows.map(()=>1n);break
    case 'exact':weights=rows.map(x=>amount(x.value));break
    case 'percent':
      weights=rows.map(x=>amount(x.value,2))
      check(weights.reduce((a,b)=>a+b,0n)===10000n,'Percentages must total 100%.')
      break
    case 'work':
      weights=rows.map(x=>{
        check(/^[1-9]\d{0,11}$/.test(x.value),'Work shares must be positive whole numbers.')
        return BigInt(x.value)
      })
      break
    default:throw Error('Unknown split mode.')
  }
  const total=mode==='exact'?weights.reduce((a,b)=>a+b,0n):amount(budget)
  check(total<=MAX_PLAN,'This rehearsal allows up to '+format(MAX_PLAN)+' TLV including room for setup.')
  const shares=distribute(total,weights,addresses)
  return {total,shares,weights}
}
export async function makePlan(mode,budget,rows){
  const {total,shares}=allocation(mode,budget,rows)
  const recipients=rows.map((r,i)=>({address:r.address,atlv:String(shares[i])}))
  await verifyAddresses(recipients.map(r=>r.address))
  return {format:'talva-split/1',network:NETWORK,recipients,totalAtlv:String(total),maxFeeAtlv:MAX_FEE}
}
export async function parsePlan(text){
  check(typeof text==='string'&&text.length<=4096,'Invalid file size.')
  const clean=text.replace(/\r?\n$/,'')
  const {recipients}=JSON.parse(clean)
  check(Array.isArray(recipients)&&recipients.length>=2&&recipients.length<=8,'Invalid recipient count.')
  const rows=recipients.map(({address,atlv})=>{
    check(typeof atlv==='string'&&/^[1-9]\d{0,19}$/.test(atlv),'Invalid atlv.')
    return {address,value:format(atlv)}
  })
  const plan=await makePlan('exact','',rows)
  check(JSON.stringify(plan)===clean,'Plan contents, fee or total do not match.')
  return plan
}
