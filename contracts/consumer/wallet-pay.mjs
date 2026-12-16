// One explicit local session, a fresh wallet and three disposable recipients.
// The browser cannot choose endpoints, contract, keys, gas, calldata or arbitrary recipients.
import {randomBytes,createHash} from 'node:crypto'
import {mkdirSync,lstatSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {Interface} from 'ethers'
import {Devnet,address,devKey,formatTLV,signDev,txId} from '../../packages/sdk/index.ts'
import {createSite} from '../../apps/site/server.mjs'
import {parseSplit,splitKey,splitOperation,snapshot,inspect,reserveSplit} from './split.mjs'
import {buildConsumer} from './artifacts.mjs'

const sha=s=>createHash('sha256').update(s).digest('hex')
const must=(ok,why)=>{if(!ok)throw Error(why)}
const sessionDir=fileURLToPath(new URL('../../.local/split-pay/',import.meta.url))
const rpc=port=>'http://127.0.0.1:'+port
const lifetime=20*60_000

export function sessionPlan(text,roster){
  const plan=parseSplit(text)
  must(plan.recipients.length<=roster.length&&plan.recipients.every(r=>roster.includes(r.address)),
    'Use this session’s registered recipients.')
  must(BigInt(plan.totalAtlv)<=20n*10n**18n,'This demo permits at most 20 TLV.')
  return plan
}

export async function createPayout(pin,offset=0){
  must(/^[a-f0-9]{64}$/.test(pin??''),'Use the trusted TALVA_GENESIS from your devnet initializer.')
  must(Number.isSafeInteger(offset)&&offset>=0&&offset<=30000,'Bad development port offset')
  const clients=await Promise.all([18545,18555,18565,18575].map(p=>Devnet.connect(rpc(p+offset),pin)))
  const payer=devKey(),recipients=[devKey(),devKey(),devKey()],setup=[]
  const artifact=buildConsumer().SplitPay
  for(const key of [payer,...recipients]){
    const reg=await clients[0].sendDev(key,{kind:'register'})
    must(reg.status==='success','Registration failed')
    setup.push(reg)
  }
  const deployment=await clients[0].sendDev(payer,{kind:'evm-create',data:artifact.bytecode})
  const contract=deployment.contractAddress
  must(deployment.status==='success'&&/^0x[0-9a-f]{40}$/.test(contract),'SplitPay deployment failed')
  setup.push(deployment)
  const roster=recipients.map(k=>address(k.id))
  const sender=payer.id
  const wallet=await clients[0].account(sender)
  const info={roster,sender:address(sender),contract,genesis:pin,balance:formatTLV(wallet.balance),
    setupFee:setup.reduce((sum,r)=>sum+BigInt(r.fee),0n).toString()}
  const abi=new Interface(artifact.abi)
  async function settle(plan,notify){
    const before=await snapshot(clients[0],plan,sender,contract,artifact.runtime)
    must(before.balance===wallet.balance&&before.nonce===wallet.nonce,'Wallet changed during review')
    const request=splitOperation(plan,contract,sender,abi)
    const body=await clients[0].prepare(sender,request)
    must(JSON.parse(body)[10]===before.nonce,'Unexpected nonce')
    const wire=signDev(payer,body),id=txId(wire)
    const planKey=splitKey(pin,plan)
    const record={planKey,text:JSON.stringify(plan),id,sender,contract,before}
    mkdirSync(sessionDir,{recursive:true,mode:0o700})
    must(lstatSync(sessionDir).isDirectory(),'Bad journal')
    reserveSplit(join(sessionDir,planKey+'.json'),record)
    notify(id)
    const receipt=await clients[0].submit(wire)
    const summaries=await Promise.all(clients.map(async c=>{
      const r=await c.wait(id)
      must(JSON.stringify(r)===JSON.stringify(receipt),'Receipts do not match')
      return inspect(c,plan,artifact,record,r)
    }))
    must(summaries.every(s=>JSON.stringify(s)===JSON.stringify(summaries[0])),'Split observations differ')
    return {...summaries[0],observers:summaries.length}
  }
  return {info,settle}
}

export function session({info,settle},clock=Date.now){
  const deadline=clock()+lifetime
  let state={phase:'ready'}
  const publicState=()=>({info,...state})
  return {
    async act(action,raw){
      if(action==='status'&&raw==='{}')return publicState()
      must(clock()<deadline,'Session expired')
      if(action==='prepare'){
        must(state.phase==='ready','Session unavailable')
        const plan=sessionPlan(raw,info.roster)
        const canonical=JSON.stringify(plan)
        state={phase:'review',plan,hash:sha(canonical),review:randomBytes(20).toString('hex'),
          expires:Math.min(deadline,clock()+120_000)}
        return publicState()
      }
      must(state.phase==='review'&&raw===JSON.stringify({review:state.review,hash:state.hash}),'Review changed or already used')
      if(action==='cancel'){state={phase:'ready'};return publicState()}
      must(action==='confirm'&&clock()<state.expires,'Review expired or invalid')
      const {plan,hash}=state
      // Close the authorization before the first await. Never auto-retry a failed submission.
      state={phase:'submitting',plan,hash}
      try{
        const payment=await settle(plan,id=>{state={...state,txId:id}})
        state={...state,phase:'observed',payment}
      }catch{
        state={...state,phase:state.txId?'unknown':'stopped'}
      }
      return publicState()
    }
  }
}

export function serve(pay,offset=0){
  const token=randomBytes(32).toString('hex'),control=session(pay)
  const server=createSite({TALVA_NODE_URL:rpc(26657+offset),TALVA_APP_URL:rpc(18545+offset)})
  const [site]=server.listeners('request')
  server.removeListener('request',site)
  server.on('request',async(req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    const reject=code=>{res.writeHead(code);res.end()}
    if(req.headers.host!==host||req.headers['sec-fetch-site']==='cross-site')return reject(403)
    if(!req.url.startsWith('/private/')){
      if(req.method!=='GET'||!/^\/(?:split\/|explorer\/|api\/(?:tx\/|status$)|brand\/|[a-z-]+\.(?:css|mjs|svg)$|policy\.json$)/.test(req.url))return reject(404)
      return site(req,res)
    }
    if(req.headers.origin!=='http://'+host||req.method!=='POST'||req.headers.authorization!=='Bearer '+token||
       req.headers['content-type']!=='application/json')return reject(403)
    if(!/^\/private\/(status|prepare|confirm|cancel)$/.test(req.url))return reject(404)
    try{
      let text=''
      for await(const chunk of req){
        if(chunk.length+text.length>4096)return reject(413)
        text+=chunk.toString('utf8')
      }
      const result=await control.act(req.url.slice(9),text)
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(result))
    }catch{return reject(409)}
  })
  return {server,token}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  must(process.argv.length===3&&process.argv[2]==='--disposable','Use --disposable on a private local devnet')
  const offset=Number(process.env.TALVA_PORT_OFFSET??0)
  const {server,token}=serve(await createPayout(process.env.TALVA_GENESIS,offset),offset)
  server.listen(0,'127.0.0.1',()=>{
    console.log('Private one-payment link. Do not share. Registrations and deployment already charged to test grants.')
    console.log(rpc(server.address().port)+'/split/#session='+token)
  })
  setTimeout(()=>server.close(),lifetime+60_000).unref()
}
