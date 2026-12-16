import {createStaging} from './staging.mjs';
import {createContinuity} from './continuity.mjs';
import {reviewOwnerChallenge,parseRequest} from './authorization.mjs';
import {writeSiteTrust,siteOperations} from './operations.mjs';
import {createPrivateKey,generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {approve,canonical,newPolicy,publicID,requireThat,rotateOwner,sha,toPublic,validatePolicy} from './policy.mjs';
import {audit,loadState} from './ledger.mjs';
import {createOwnerServer} from './server.mjs';
import {createInterface} from 'node:readline/promises';

process.umask(0o077);
const [command,rawDir,secondary,third]=process.argv.slice(2);
const dir=rawDir?resolve(rawDir):'';
const read=f=>readFileSync(f);
const json=f=>JSON.parse(read(f));
const write=(path,data)=>writeFileSync(path,data,{mode:0o600,flag:'wx',flush:true});
const encoded=(key,pw)=>key.export({type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase:pw});
const privateFile=p=>{const s=lstatSync(p);requireThat(s.isFile() && !(s.mode&0o077),'private file required');return read(p)};
async function main(){
  requireThat(!!dir,'missing directory');
  if (command==='dev-init') {
    const port=Number(secondary??19443);
    const listener=(await import('node:net')).createServer();
    requireThat(Number.isInteger(port) && port>=1024 && port<=65535);
    await new Promise((yes,no)=>listener.once('error',no).listen(port,'127.0.0.1',yes));
    await new Promise(r=>listener.close(r));
    mkdirSync(dir,{mode:0o700});
    const state=join(dir,'control'),offline=join(dir,'offline');
    mkdirSync(state,{mode:0o700});mkdirSync(offline,{mode:0o700});
    // Development only. The deployment server path never opens any file in offline/.
    const pw=randomBytes(32), seal=randomBytes(32);
    write(join(offline,'dev-unlock.bin'),pw);
    write(join(dir,'seal.bin'),seal);
    function generate(name){
      const key=generateKeyPairSync('ml-dsa-65').privateKey;
      write(join(offline,name+'.pem'),encoded(key,pw));return toPublic(key);
    }
    const roles={owner:generate('owner')};
    for(const [name,count] of [['release',5],['recovery',3],['company',5],['community',9]])
      roles[name]=Array.from({length:count},(_,i)=>generate(name+'-'+(i+1)));
    const policy=newPolicy(roles,'talva-devnet-1','https://127.0.0.1:'+port);
    execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes',
      '-subj','/CN=TALVA development loopback','-addext','subjectAltName=IP:127.0.0.1','-days','7',
      '-keyout',join(state,'tls.key'),'-out',join(state,'tls.crt')],{stdio:'ignore'});
    write(join(offline,'policy.json'),canonical(policy));
    loadState(state,seal,policy).close();
    console.log('DEV ONLY · instance',policy.instance,'origin',policy.origin);
    return;
  }
  if(command==='sign'){
    const policy=validatePolicy(json(join(dir,'policy.json')));
    const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
    try{
      const raw=await rl.question('Paste one challenge line: ');
      requireThat(Buffer.byteLength(raw)<=16384);
      const c=reviewOwnerChallenge(parseRequest(raw),policy);
      const {kid,expires}=c;
      if(c.action==='lockdown')console.log('Owner login will stop. Two recovery holders must rotate the key offline.');
      console.log('Review the exact DEV request. Verify instance and origin independently:');
      console.log(JSON.stringify(c,null,2));
      requireThat((await rl.question('Type APPROVE to sign: '))==='APPROVE' && Date.now()<expires);
      const key=createPrivateKey({key:privateFile(join(dir,'owner.pem')),passphrase:privateFile(join(dir,'dev-unlock.bin'))});
      const proof=approve(key,'owner',c);requireThat(proof.kid===kid);
      console.log(JSON.stringify(proof));
    }finally{rl.close()}
    return;
  }
  if(command==='bootstrap'){
    // Operator provides public policy only. No real signer material enters the service.
    requireThat(!!secondary && !!third);
    const p=validatePolicy(json(secondary));loadState(dir,privateFile(third),p).close();
    console.log('Registered development instance',p.instance);
    return;
  }
  if(command==='recover'){
    requireThat(!!secondary && !!third);
    const s=loadState(dir,privateFile(secondary));
    try{
      const {intent,proofs}=json(third);
      s.change(draft=>{
        draft.policy=rotateOwner(draft.policy,intent,proofs);
        draft.siteHeads={};
        audit(draft,'owner-rotation','accepted',Date.now(),sha(canonical(intent)),proofs.map(p=>p.kid));
      });
      console.log('Owner rotated; update the offline public policy to epoch',s.read().policy.epoch);
    }finally{s.close()}
    return;
  }
  requireThat(['serve','site-trust'].includes(command)&&!!secondary,'use dev-init, bootstrap, serve, sign, site-trust or recover');
  const seal=privateFile(secondary),state=loadState(dir,seal);
  const controls=process.env.TALVA_SITE_OPERATIONS;
  if(command==='site-trust'){
    try{
      const {policy,siteHeads}=state.read();
      requireThat(!!controls&&!!third&&!Object.keys(siteHeads??{}).length);
      requireThat(!lstatSync(controls,{throwIfNoEntry:false})&&!lstatSync(third,{throwIfNoEntry:false}));
      writeSiteTrust(third,policy);
      siteOperations(controls,policy,{create:true});
      console.log('Created new public verification pins and site maintenance journal.');
    }finally{state.close()}
    return;
  }
  try {
    const origin=state.read().policy.origin;
    const server=createOwnerServer(state,{cert:read(join(dir,'tls.crt')),key:privateFile(join(dir,'tls.key'))},
      {controlDir:dir,staging:process.env.TALVA_OWNER_CANDIDATE?createStaging(process.env.TALVA_OWNER_CANARY_DIR,
          process.env.TALVA_OWNER_CANDIDATE,state.read().policy):null,continuity:createContinuity(dir,seal,state),
        operations:controls?siteOperations(controls,state.read().policy):null,
        sitePort:process.env.TALVA_OWNER_SITES_PORT,siteSignals:process.env.TALVA_SITE_SIGNALS,labFolder:process.env.TALVA_OWNER_LABS,
        labDigest:process.env.TALVA_OWNER_REPORT_SHA256,
        canaryDir:process.env.TALVA_OWNER_CANARY_DIR,rpcPort:Number(process.env.TALVA_OWNER_APP_PORT??18545),
        expectedGenesis:process.env.TALVA_OWNER_GENESIS,cometGenesis:process.env.TALVA_OWNER_COMET_GENESIS,
        fleetPorts:process.env.TALVA_OWNER_NODE_PORTS,watchedTreasury:process.env.TALVA_OWNER_WATCH_ACCOUNT});
    server.once('error',()=>{state.close();console.error('Owner listener unavailable. Check TLS, port and state.');process.exitCode=1});
    server.listen(Number(new URL(origin).port),'127.0.0.1',()=>console.log('Development-only owner console:',origin));
    const close=()=>server.close(()=>{state.close();process.exit(0)});
    process.once('SIGTERM',close);process.once('SIGINT',close);
  }catch(e){state.close();throw e}
}
main().catch(()=>{console.error('Owner operation failed closed. Check inputs, private permissions, clock, lock and runbook.');process.exitCode=1});
