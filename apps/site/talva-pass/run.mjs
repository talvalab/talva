// Explicit local reference. Never imports a key, uses a real vault, or exposes signing as an API.
import {createInterface as readline} from 'node:readline/promises';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {Interface,ZeroAddress,getCreateAddress} from '../../../contracts/node_modules/ethers/lib.esm/index.js';
import {createSite} from '../server.mjs';
import {Devnet,devKey,decode,handle,signDev,txId} from '../../../packages/sdk/index.ts';
import {compileTalvaPass,expectedTalvaPassRuntime} from '../../../contracts/talva-pass/compile.mjs';
import {makePassApi,scopeFor,tournamentAction,digestHex} from './api.mjs';

const [pin,sitePort='4188',...rest]=process.argv.slice(2);
const isPin=/^[a-f0-9]{64}$/;
const appPort=/^[1-9][0-9]{0,4}$/;
function requireCheck(condition,message) {if(!condition) throw Error(message);}
async function main() {
  requireCheck(process.stdin.isTTY && process.stdout.isTTY,'An interactive terminal is required.');
  requireCheck(!rest.length && isPin.test(pin) && !/^0+$/.test(pin) && appPort.test(sitePort) &&
    +sitePort>=1024 && +sitePort<=65535,'Usage: node apps/site/talva-pass/run.mjs TRUSTED_GENESIS [SITE_PORT]');
  const origin='http://127.0.0.1:'+sitePort;
  const client=await Devnet.connect(process.env.TALVA_RPC||'http://127.0.0.1:18545',pin);
  const rl=readline({input:process.stdin,output:process.stdout,historySize:0});
  let api;
  const server=createSite(process.env,{passApi:(req,res)=>{
    if(api) return api.handleHttp(req,res);
    res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify({error:'Awaiting disposable development setup.'}));
  }});
  server.requestTimeout=7000;
  server.headersTimeout=5000;
  // No keep-alive for this interactive terminal scope.
  server.keepAliveTimeout=1000;
  const close=()=>{rl.close();server.close();};
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
  try {
    server.listen(+sitePort,'127.0.0.1');
    await once(server,'listening');
    console.log('TALVA Pass • Disposable local development only\nRPC: '+client.base+'\nGenesis: '+pin+'\nApp origin: '+origin);
    console.log('Set up three temporary ML-DSA-65 accounts, issue one valueless collectible, and grant a temporary tournament right.');
    requireCheck(await rl.question('Type APPROVE SETUP to continue: ') === 'APPROVE SETUP','Setup cancelled.');
    const issuer=devKey(), owner=devKey(), guest=devKey();
    for (const identity of [issuer,owner,guest]) assert.equal((await client.sendDev(identity,{kind:'register'})).status,'success');
    const artifact=compileTalvaPass(), abi=new Interface(artifact.abi);
    const issuerNonce=BigInt((await client.account(issuer.id)).nonce);
    const expectedAddress=getCreateAddress({from:handle(issuer.id),nonce:issuerNonce}).toLowerCase();
    const create=await client.sendDev(issuer,{kind:'evm-create',data:artifact.bytecode,gasLimit:'8000000'});
    assert.equal(create.status,'success','Devnet deployment reverted.');
    const collection=create.contractAddress;
    assert.equal(collection,expectedAddress,'Predicted deployment address mismatch.');
    const expectedCode=expectedTalvaPassRuntime(handle(issuer.id));
    const deployed=await client.get('/v1/contracts/'+collection);
    assert.equal(deployed.code,expectedCode,'Compiled publisher-bound runtime does not match the node.');
    const action=(identity,name,args)=>client.sendDev(identity,{kind:'evm-call',to:collection,data:abi.encodeFunctionData(name,args).slice(2)});
    const mint=await action(issuer,'mint',[handle(owner.id),'0x'+randomBytes(32).toString('hex')]);
    assert.equal(mint.status,'success','Pass issuance reverted.');
    const minted=mint.logs.filter(x=>x.address===collection).map(log=>abi.parseLog(log)).find(event=>event?.name==='Transfer');
    assert.equal(minted.args.from,ZeroAddress);
    assert.equal(minted.args.to.toLowerCase(),handle(owner.id));
    const tokenId=minted.args.tokenId.toString();
    const appScope=scopeFor(origin);
    const validThroughHeight=(await client.status()).height+500;
    const grant=await action(owner,'grantUse',[tokenId,handle(guest.id),appScope,tournamentAction,validThroughHeight]);
    assert.equal(grant.status,'success','Use grant reverted.');
    const granted=grant.logs.filter(x=>x.address===collection).map(log=>abi.parseLog(log)).find(event=>event?.name==='UseGranted');
    assert.deepEqual([granted.args.tokenId.toString(),granted.args.user.toLowerCase(),granted.args.appScope,
      granted.args.action,Number(granted.args.validThroughHeight)],[tokenId,handle(guest.id),appScope,tournamentAction,validThroughHeight]);
    api=makePassApi({origin,client,collection,user:guest.id,tokenId,grantHeight:grant.height,
      validThroughHeight,deployTx:create.txId,mintTx:mint.txId,grantTx:grant.txId,
      runtimeHash:digestHex(Buffer.from(expectedCode.slice(2),'hex'))});
    console.log('Owner: '+owner.id+'\nDisposable guest: '+guest.id+'\nCollection: '+collection+'\nSite: '+origin+'/talva-pass/');
    while (!rl.closed) {
      try {
        const challenge=await rl.question('Paste the public browser challenge (or EXIT): ');
        if(challenge==='EXIT') break;
        const terms=api.review(challenge);
        console.log('Request: Tournament entry only\nOrigin: '+origin+'\nCollection: '+collection+'\nItem: '+tokenId+
          '\nGuest: '+guest.id+'\nScope: '+appScope+'\nAction: '+tournamentAction+'\nValid through block: '+validThroughHeight+
          '\nChallenge: '+challenge+'\nFee ceiling: 5000000 aTLV • No funds sent');
        if(await rl.question('Type APPROVE USE to sign: ')!=='APPROVE USE') {
          console.log('Use not signed.');
          continue;
        }
        api.review(challenge);
        const status=await client.status();
        requireCheck(status.height>=terms.minHeight-1 && status.height<validThroughHeight,'No block remains for this grant.');
        const data=abi.encodeFunctionData('exerciseUse',[tokenId,appScope,tournamentAction,challenge]).slice(2);
        const body=await client.prepare(guest.id,{kind:'evm-call',to:collection,data,gasLimit:'5000000'});
        const fields=decode(body);
        requireCheck(fields[4]===pin && fields[5]==='evm-call' && fields[6]===guest.id &&
          fields[12]===collection && fields[13]==='0' && fields[14]===data &&
          fields[15]==='5000000' && fields[16]==='1' && fields[17]==='0' && fields[18]==='',
        'Prepared transaction changed.');
        api.review(challenge);
        const wire=signDev(guest,body);
        console.log('Exact transaction ID: '+txId(wire)+' (check receipt before any retry)');
        const receipt=await client.submit(wire);
        console.log('Use receipt: '+receipt.txId+' '+receipt.status+' at block '+receipt.height);
        if(receipt.status==='success') console.log('Paste this receipt ID in the browser to verify the challenge.');
      } catch(error) {
        if(!rl.closed) console.error('Use not verified: '+String(error.message));
      }
    }
  } finally {
    close();
    server.closeAllConnections();
    process.off('SIGINT',close);
    process.off('SIGTERM',close);
  }
}
main().catch(error=>{console.error(String(error.message));process.exitCode=1;});
