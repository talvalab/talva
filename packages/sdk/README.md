# Development SDK • Node 24.24.x

No dependencies. Run `node packages/sdk/test.ts` offline; `node packages/sdk/demo.ts` explicitly consumes grants on the local devnet. The default RPC is http://127.0.0.1:18545. See ../../protocol/transaction.md, ../../apps/wallet-desktop for native signing and ../../contracts for deployment and issuer flows.

```ts
import { Devnet, devKey, parseTLV } from './index.ts';
const client = await Devnet.connect(process.env.TALVA_RPC, process.env.TALVA_GENESIS);
const test = devKey(); // ephemeral disposable devnet fixture only
await client.sendDev(test, {kind:'register'});
const [validator] = await client.get('/v1/validators');
await client.sendDev(test, {kind:'delegate', to:validator.id, value:parseTLV('0.01')});
console.log(await client.account(test.id));
```

For a real native-wallet path use the separate wallet command. prepare returns a canonical intent string, not authorization. verifyEnvelope checks the transaction sender's signature and wire structure, NOT sponsor identity, ledger state, contract policy, replay state or inclusion. For sponsored development calls verifySponsor additionally requires the authoritative sponsor public key. submit rechecks sender, network and expiry and polls a local receipt. Check the returned status, including reverts. Never retry blindly after timeout. Pin the exact local genesis hash for trust decisions; RPC state is not independently authenticated.

Solidity bytecode and ABI encoders are reusable. Use lowercase hex without 0x for bytecode/calldata and a 0x-prefixed contract destination. A 20-byte handle alone is not a spending identity. Ethereum private keys, personal_sign, raw RLP and generic Ethereum JSON-RPC signing providers are intentionally not accepted. For browser read-only sharing see ../connector/example.html. No real assets.
