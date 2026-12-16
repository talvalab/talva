// Dedicated loopback origin. The only chain-facing operation is a pinned account read.
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Devnet,decodeAddress} from '../../packages/sdk/index.ts';
import {accountQuery,balanceSnapshot} from './model.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url));
function qrModule(){
  // Link the locked browser-compatible QR core without eval, remote scripts or a CDN.
  const source=name=>read('../../contracts/node_modules/'+name).toString();
  const libs=[['qrcode','1.5.4','license'],['dijkstrajs','1.0.3','LICENSE.md']];
  const license=libs.map(([name,version,file])=>{
    if(JSON.parse(source(name+'/package.json')).version!==version)throw Error('Unexpected '+name+' dependency.');
    return '/*\n'+source(name+'/'+file).replaceAll('*/','* /')+'\n*/\n';
  }).join('');
  const modules=new Map();
  function include(name){
    if(modules.has(name))return;
    if(name!=='dijkstrajs'&&!/^\.\/[a-z-]+$/.test(name))throw Error('Unexpected QR module.');
    const body=source(name==='dijkstrajs'?'dijkstrajs/dijkstra.js':'qrcode/lib/core/'+name.slice(2)+'.js');
    modules.set(name,JSON.stringify(name)+':function(module,exports,require){\n'+body+'\n}');
    for(const [,dep] of body.matchAll(/require\('([^']+)'\)/g))include(dep);
  }
  include('./qrcode');
  return license+'const definitions={'+[...modules.values()].join(',\n')+'};\n'+
    'const modules=new Map();function load(name){if(!modules.has(name)){const m={exports:{}};modules.set(name,m);'+
    'definitions[name](m,m.exports,load)}return modules.get(name).exports}\n'+
    'export const create=load("./qrcode").create;\n';
}

const mime={'html':'text/html','webmanifest':'application/manifest+json','mjs':'text/javascript',
  'js':'text/javascript','css':'text/css','png':'image/png','svg':'image/svg+xml'};
function assets(){
  const items=new Map([['/',read('index.html')],['/qr.mjs',Buffer.from(qrModule())]]);
  for(const file of ['wallet.mjs','model.mjs','app.webmanifest','style.css','wallet-192.png','wallet-512.png'])
    items.set('/'+file,read(file));
  for(const file of ['talva-lockup.svg','talva-lockup-inverse.svg','coin.svg'])
    items.set('/'+file,read('../../packages/brand/'+file));
  const worker=read('worker.js').toString().replace('/* @ASSETS@ */[]',JSON.stringify([...items.keys()]));
  const digest=createHash('sha256').update(worker);
  for(const data of items.values())digest.update(data);
  items.set('/worker.js',Buffer.from(worker.replace('@DIGEST@',digest.digest('hex'))));
  return items;
}

function reply(res,status,body='',type='text/plain'){
  res.writeHead(status,{'Content-Type':type+(type==='image/png'?'':'; charset=utf-8')});
  res.end(body);
}
async function balance(req,res,genesis,rpc,host){
  if(req.method!=='POST'||req.headers.origin!=='http://'+host||
    req.headers['content-type']!=='application/json'||req.headers['x-talva-view']!=='1'||
    (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return reply(res,403);
  if(!genesis)return reply(res,503);
  if(req.headers['transfer-encoding']||!(Number(req.headers['content-length'])<=400))return reply(res,413);
  let body='';
  for await(const chunk of req){
    if(body.length+chunk.length>400)return reply(res,413);
    body+=chunk.toString('utf8');
  }
  let query;
  try{
    const input=JSON.parse(body);
    query=await accountQuery(input.address,genesis);
    if(body!==JSON.stringify(query))return reply(res,400);
  }catch{return reply(res,400)}
  try{
    const client=await Devnet.connect(rpc,genesis);
    const user=await client.account(decodeAddress(query.address));
    const {height}=await client.status();
    const snapshot={...query,atlv:user.balance,height};
    balanceSnapshot(query,snapshot);
    return reply(res,200,JSON.stringify(snapshot),'application/json');
  }catch{return reply(res,502)}
}

export function walletServer(env=process.env){
  const genesis=env.TALVA_GENESIS,rpc=env.TALVA_RPC??'http://127.0.0.1:18545';
  const endpoint=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(rpc);
  if(!endpoint||Number(endpoint[1])>65535)throw Error('Only a numeric loopback Talva RPC is allowed.');
  if(genesis!==undefined&&!/^[0-9a-f]{64}$/.test(genesis))throw Error('Invalid TALVA_GENESIS.');
  const files=assets();
  return createServer({requestTimeout:15000,headersTimeout:8000},async (req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'");
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    try{
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host)return reply(res,403);
      if(req.url==='/api/balance')return await balance(req,res,genesis,rpc,host);
      if(req.method!=='GET'||!files.has(req.url))return reply(res,404);
      res.setHeader('Cache-Control','no-cache');
      return reply(res,200,files.get(req.url),mime[req.url==='/'?'html':req.url.split('.').pop()]);
    }catch{if(!res.headersSent)reply(res,400);else res.destroy()}
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=Number(process.env.TALVA_MOBILE_PORT??4198);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid TALVA_MOBILE_PORT.');
  walletServer().listen(port,'127.0.0.1',()=>console.log('Talva Wallet companion http://127.0.0.1:'+port+'/'));
}
