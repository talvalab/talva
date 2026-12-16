// Disposable Node 24 fixture only. No wallet file, seed, persistent key, RPC,
// generic signing method or signing of SDK transaction envelopes.
import {generateKeyPairSync, sign} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {accountId} from '../../packages/sdk/index.ts';
import {inspectChallenge, paperOrigin, transcript} from './auth.mjs';

export class PaperWallet {
  #origin;
  #key;
  #raw;
  constructor({origin}) {
    this.#origin = paperOrigin(origin);
    const {publicKey, privateKey} = generateKeyPairSync('ml-dsa-65');
    const der = publicKey.export({format: 'der', type: 'spki'});
    if (der.subarray(0, -1952).toString('hex') !== '308207b2300b0609608648016503040312038207a100') {
      throw new Error('Unsupported ML-DSA-65 key encoding');
    }
    this.#raw = der.subarray(-1952);
    this.#key = privateKey;
    this.account = accountId(this.#raw.toString('hex'));
    Object.freeze(this);
  }

  #review(challenge) {
    const request = inspectChallenge(challenge, this.#origin);
    if (request.account && request.account !== this.account) throw new Error('Wrong paper wallet');
    return request;
  }

  describe(challenge) {
    const {network, chain, origin, pair, action, expiresAt, terms, feeBps, nonce} = this.#review(challenge);
    const description = [
      'SIMULATION ONLY  |  ' + network + ' (' + chain + ')  |  ' + origin,
      'Paper wallet: ' + this.account,
      'Expires: ' + new Date(expiresAt).toISOString() + '  |  Request: ' + nonce.slice(0, 12)
    ];
    if (action === 'login') description.push('CONNECT to a temporary paper session. No spending permission.');
    if (action === 'cancel') description.push('CANCEL paper order ' + terms.id + ' on ' + pair);
    if (action === 'order') {
      const {side, type, price, quantity} = terms;
      description.push(pair + '  |  ' + type.toUpperCase() + '  |  Fee ' + feeBps + ' bps',
        side.toUpperCase() + ' ' + quantity + ' TLV at ' +
        (side === 'buy' ? 'most ' : 'least ') + price + ' TTUSD per TLV',
        type === 'ioc' ? 'Cancel any unfilled quantity immediately.' : 'Leave any unfilled quantity open.');
    }
    return description.join('\n');
  }

  approve(challenge) {
    this.#review(challenge); // recheck expiry after manual review
    const signature = sign(null, transcript(challenge, this.account), this.#key);
    return 'TPP1.' + Buffer.concat([this.#raw, signature]).toString('base64url');
  }
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length > 3) {
    throw new Error('Use an interactive terminal: node services/market/paper-wallet.mjs [ORIGIN]');
  }
  const origin = paperOrigin(process.argv[2] ?? 'http://127.0.0.1:4173');
  const wallet = new PaperWallet({origin});
  console.log('TALVA | Disposable paper wallet only | ' + origin);
  console.log('Never paste a seed or private key. Keep this terminal open. Type exit to discard this identity.');
  const rl = createInterface({input: process.stdin, output: process.stdout, historySize: 0});
  try {
    while (!rl.closed) {
      const challenge = (await rl.question('\nPaste TPM1 challenge: ')).trim();
      if (challenge === 'exit') break;
      try {
        console.log(wallet.describe(challenge));
        if (await rl.question('Type APPROVE to sign, or Enter to reject: ') !== 'APPROVE') {
          console.log('Rejected.');
          continue;
        }
        console.log('Copy the single TPP1 line into the market:');
        console.log(wallet.approve(challenge));
      } catch {
        console.error('Rejected: invalid or expired challenge, origin or account mismatch.');
      }
    }
  } finally {
    rl.close();
  }
}

if (import.meta.main) main().catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
