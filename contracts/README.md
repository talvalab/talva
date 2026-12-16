# Issuer laboratory: TALVA devnet only

Node 24.24.0, npm 11.21.3. From this directory:

```sh
npm ci --ignore-scripts
npm run build
npm test
node --test ../services/payments/*.test.mjs ../services/paymaster/*.test.mjs
# Only when the four local nodes are running:
npm run demo
```

Build uses pinned [solc-js](https://github.com/ethereum/solc-js) Standard JSON, Shanghai, optimizer 200 runs. See `build/TTUSD.json` for source hash, creation-bytecode hash (before constructor parameters), compilation settings, ABI, runtime template, immutable offsets and example metadata. [EthereumJS VM](https://github.com/ethereumjs/ethereumjs-monorepo/tree/master/packages/vm) tests execute the compiled bytecode against isolated registry fixtures; they are not consensus tests. The optional [vault](vaults/README.md) has separate bytecode, no default deployment.

`npm run demo` uses the Node SDK with loopback RPC (default http://127.0.0.1:18545, optional TALVA_RPC). It generates disposable keys, registers six accounts, deploys the token, checks the deployed code against compiled runtime and both expected immutable values, then proves a mint, transfer, [sponsored](../services/paymaster/README.md) payment with [merchant](../services/payments/README.md) invoice QR and signed callback, sponsored revert and burn. It compares native fee debits and reconstructs base-unit balances/supply from ordered logs. Each run changes local test state and generates different keys/identifiers. Do not reuse demo addresses; the process discards spending keys. No live endpoint, real money, or public deployment.

## Authorization and reporting

- Chain 771811 only. Registered accounts are looked up at 0x101 via isPQAccount(address), and the 0x102 precompile verifies exactly packed 20-byte EVM handle + 32-byte digest + 3309-byte ML-DSA-65 signature. Signed message = ASCII TALVA/issuer/v1, one zero byte, digest. No ecrecover, permit, upgrade key, proxy or fallback owner.
- In [codec.mjs](issuer/codec.mjs), prepare with the pinned genesis and three independently checked full account IDs mapped to canonical registered handles. Confirm each binding against trusted state. For every administrative change verify the on-chain governor list, nonce, target, exact value and expiry (block height, at most 1000 ahead). Two distinct slots sign in ascending order. The digest includes ordered governors, chain, genesis, contract, metadata and all action terms. For rotation, value is the slot, target is the replacement. Rebuild the codec with the new set afterwards. The example uses a single process and disposable keys, **not** independent operational custody.
- Issuer actions: mint (cap 1 billion whole test units), pause, freeze, require allowlist, set allowlist entry, rotate one slot. See contract for exact argument rules. Token holders burn only their own funds. No issuer right over native TLV or another asset. Index Transfer (including issuance/burn), Approval, Governed, IssuerSet and SponsorCharge. `reconcile` requires complete finalized ordered history from deployment; storage completeness and independent finality proofs remain integrator responsibilities. Never treat a submitted tx, ticker or anonymous log as payment.
- [ERC-20](https://eips.ethereum.org/EIPS/eip-20) interface with deliberate restrictions: registered PQ users only, no arbitrary contract recipients, reset nonzero allowance to zero before replacing; revocation permitted while paused. Not drop-in DeFi compatibility. New versions require a separate deployment and explicit migration; nothing automatically moves user funds.

An issuer-native asset is minted on this network by its disclosed issuer. TTUSD is an unaudited test asset with six decimals and **no backing, redemption, peg or external affiliation**. A wrapped asset additionally depends on bridge custody and cross-network accounting; no bridge is provided. Anyone can deploy unrelated code using a similar name or ticker. Verify genesis, address, deployment transaction, source/settings, immutable metadata, runtime hash, threshold configuration and current roles. Even a match proves neither ownership by a particular business nor solvency. Production requires independent review, separated signers, monitoring, policy approval, legal review and a verified node trust path.
