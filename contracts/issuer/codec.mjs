import { AbiCoder, Interface, concat, getBytes, hexlify, sha256, ZeroAddress } from 'ethers';
import { sign } from 'node:crypto';

const abi = AbiCoder.defaultAbiCoder();
export const action = Object.freeze({ mint: 0, pause: 1, freeze: 2, requireAllowlist: 3, allow: 4, rotate: 5 });
export const issuerMessage = digest => Buffer.concat([Buffer.from('TALVA/issuer/v1\0'), getBytes(digest)]);

export function prepare(artifact, genesis, authorities) {
  if (!/^[0-9a-f]{64}$/.test(genesis) || new Set(authorities).size !== 3 || authorities.length !== 3) throw Error('devnet identities');
  const coder = new Interface(artifact.abi);
  const init = [`0x${genesis}`, `0x${artifact.metadataHash}`, authorities];
  const deploy = concat(['0x'+artifact.bytecode, coder.encodeDeploy(init)]);
  const encode = (method, ...args) => coder.encodeFunctionData(method, args);
  function digest(contract, nonce, operation, target, value, expiry) {
    return sha256(abi.encode(['string','uint256','bytes32','address','bytes32','address[3]','uint256','uint8','address','uint256','uint64'],
      ['talva-devnet-1', 771811n, init[0], contract, init[1], authorities, nonce, operation, target, value, expiry]));
  }
  // Development-only software signers. A production ceremony must use separate, policy-aware signers.
  function govern(contract, nonce, operation, target, value, expiry, signers) {
    const msg = issuerMessage(digest(contract,nonce,operation,target,value,expiry));
    if (signers.length !== 2 || signers.some(s => s.key.asymmetricKeyType !== 'ml-dsa-65')) throw Error('two PQ approvals required');
    return encode('govern',operation,target,value,expiry,...signers.map(s=>s.slot),...signers.map(s=>hexlify(sign(null,msg,s.key))));
  }
  return { deploy, encode, coder, digest, govern };
}

export function reconcile(coder, contract, receipts) {
  const seen = new Set(), balances = new Map();
  let minted = 0n, burned = 0n;
  for (const receipt of receipts) {
    if (!/^[0-9a-f]{64}$/.test(receipt.txId) || seen.has(receipt.txId)) throw Error('receipt ID duplicate or malformed');
    seen.add(receipt.txId);
    if (receipt.status !== 'success') continue;
    for (const log of receipt.logs ?? []) {
      if (log.address.toLowerCase() !== contract.toLowerCase()) continue;
      const evt = coder.parseLog(log);
      if (evt?.name !== 'Transfer') continue;
      const [f, t, value] = evt.args;
      const from = f.toLowerCase(), to = t.toLowerCase();
      if (from === ZeroAddress) minted += value;
      else {
        const remaining = (balances.get(from) ?? 0n) - value;
        if (remaining < 0n) throw Error('incomplete transfer history');
        balances.set(from, remaining);
      }
      if (to === ZeroAddress) burned += value;
      else balances.set(to, (balances.get(to) ?? 0n)+value);
    }
  }
  if ([...balances.values()].reduce((a,b)=>a+b,0n) !== minted-burned) throw Error('unreconciled supply');
  return { minted,burned,supply:minted-burned,balances };
}
