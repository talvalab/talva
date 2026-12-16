// Read-only local inventory. These markers identify review sites, never certify a binary.
import {readFile} from 'node:fs/promises';
import {devKey, payload, signDev, verifyEnvelope} from '../sdk/index.ts';
import {rehearse, sample, suite} from './rotation.mjs';

const checks = [
  ['account identity', 'chain/cmd/talvad/state.go', ['TALVA/account/v1', 'b[6] != id(fromHex(key))']],
  ['transaction admission', 'chain/cmd/talvad/state.go', ['b[8] != "ml-dsa-65"', 'b[9] != "1"', 'len(sig) != 6618']],
  ['validator genesis', 'chain/cmd/talvad/main.go', ['crypto/mldsa65', 'params.Validator.PubKeyTypes = []string{pq.KeyType}']],
  ['validator updates', 'chain/cmd/talvad/app.go', ['crypto/mldsa65', 'pq.NewPubKeyFromBytes']],
  ['commit rewards', 'chain/cmd/talvad/rewards.go', ['crypto/mldsa65', 'pq.NewPubKeyFromBytes']],
  ['peer identity', 'chain/cmd/talvad/main.go', ['p2p.LoadOrGenNodeKey']],
  ['issuer authorization', 'chain/cmd/talvad/evm.go', ['TALVA/issuer/v1', 'verify(a.Key']],
  ['SDK envelope', 'packages/sdk/index.ts', ["alg==='ml-dsa-65'", "kv==='1'", '10530']],
  ['native vault', 'apps/wallet-desktop/src/vault.hpp', ['"ML-DSA-65"', 'TALVA/account/v1']],
  ['native review', 'apps/wallet-desktop/src/tx.hpp', ['f[8]=="ml-dsa-65"', 'f[9]=="1"']],
  ['sponsor', 'services/paymaster/index.mjs', ['TALVA/sponsor/v1', "'ml-dsa-65'"]],
  ['invoice', 'services/payments/signed-invoice.mjs', ['TALVA/pay/signed-invoice/v1', "'ml-dsa-65'"]],
  ['webhook', 'services/payments/index.mjs', ['TALVA/pay/webhook/v1', "'ml-dsa-65'"]]
];

export async function inventory(read = url => readFile(url, 'utf8')) {
  return Promise.all(checks.map(async ([role, path, markers]) => {
    const source = await read(new URL('../../' + path, import.meta.url));
    return {role, path, markersPresent:markers.every(marker => source.includes(marker))};
  }));
}

// Sizes only, from FIPS 204 Table 2. An estimate never enables a new verifier.
function estimate(target, bytes) {
  const [publicKey, signature] = target === suite ? [1952,3309] : [2592,4627];
  const delta = 2 * (publicKey + signature - 1952 - 3309);
  return {suite:target, publicKey, signature, extraHexBytes:delta,
    projectedEnvelopeBytes:bytes + delta, extraIntrinsicGas:4 * delta};
}

export async function preflight(target = suite) {
  if (target !== suite && target !== 'ml-dsa-87') throw Error('Unknown comparison suite');
  const sources = await inventory();
  const sender = devKey(), recipient = devKey();
  const tx = {kind:'transfer', genesis:'a'.repeat(64), sender:sender.id,
    to:recipient.id, value:'1000000000000000000', nonce:'1', expiry:'901'};
  const wire = signDev(sender, payload(tx));
  verifyEnvelope(wire);
  const fields = JSON.parse(wire)[0];
  if (fields[8] !== suite || fields[9] !== '1') throw Error('Review SDK policy drift');
  let v2Refused = false;
  try { payload({...tx, keyVersion:'2'}); } catch (error) {
    if (error.message !== 'invalid account or unsupported authorization') throw error;
    v2Refused = true;
  }
  const {account, next, signatures} = sample();
  const result = rehearse(account, next, signatures, next.activation);
  const blockers = [];
  if (sources.some(s => !s.markersPresent)) blockers.push('Review changed source markers');
  if (!v2Refused) blockers.push('Review SDK key-version support');
  if (target !== suite) blockers.push('Size comparison only. No alternate verifier in this release');
  const bytes = Buffer.byteLength(wire);
  return {
    mode:'offline devnet rehearsal', liveActivation:false, sources,
    sdk:{suite, keyVersion:1, signedEnvelopeBytes:bytes, v2Refused},
    rotation:{suite, phase:result.phase, accountPreserved:result.snapshot.id === account.id,
      modelVersion:result.snapshot.version},
    sizeEstimate:estimate(target,bytes), blockers
  };
}

if (import.meta.main) {
  try {
    if (process.argv.length > 3) throw Error('Usage: node packages/crypto-policy/preflight.mjs [ml-dsa-65|ml-dsa-87]');
    const result = await preflight(process.argv[2]);
    console.log(JSON.stringify(result,null,2));
    if (result.blockers.length) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
