# Public token templates

Two templates are available for the private development chain (chain ID 771811). Their transfers and balances are public.

- **Fixed supply:** `TalvaFixedSupply` creates a positive supply once and transfers all of it to a reviewed, registered recipient. It has no mint, burn, pause, seizure, bridge, upgrade or administrator functions. ERC-20 calls recognize registered accounts and deployed contracts; undeployed and unregistered addresses cannot receive funds. Contract recipients should be reviewed for a usable withdrawal path. Review allowances before granting them; a client changing a nonzero allowance should revoke first and wait for confirmation.
- **Governed stablecoin test:** use the existing [TTUSD issuer toolkit](../issuer-toolkit/README.md). TTUSD has two-of-three ML-DSA-65 governance, an outstanding cap, pause, freeze and optional allowlist. It is a disposable test asset and has no backing, redemption, peg or association with USDT.

Build a fixed-supply review without a wallet, signature, network connection or deployment:

```sh
node contracts/asset-templates/cli.mjs plan TRUSTED_GENESIS REQUEST.json > PLAN.json
node --test contracts/tests/asset-templates.test.mjs contracts/tests/issuer.test.mjs
```

`REQUEST.json` contains exactly `network` ("talva-devnet-1"), `chainId` (771811), `genesis`, `deployerId`, `deployerNonce` (canonical decimal string), `recipientId`, and `metadata` with `name` (1–64 printable ASCII characters without leading/trailing spaces), `symbol` (2–10 uppercase ASCII letters/digits starting with a letter), `decimals` (integer 0–18), and `supplyBaseUnits` (positive decimal string, strictly below 2^128). Supply is already in base units; the CLI does not multiply it by the decimals. The two identities and genesis use full 64 lowercase hexadecimal digits without `0x`. The independently obtained genesis is passed separately, never copied from an untrusted request. Before manual approval, verify both account registrations, the full recipient ID, the current deployer nonce, and the review fingerprint against trusted development data. The predicted CREATE address becomes stale if the nonce changes. The plan does not perform these trusted-state checks or submit transactions. Chain ID is enforced at construction; the separately pinned genesis binds the offline review, not the contract itself.

The tests use executing local EVM fixtures and a synthetic account-registry precompile. They do not verify a deployed contract or public network. Token name or symbol is presentation only, not proof of asset identity, exposure, backing or issuer. Verify genesis and contract address before attributing balances or accepting an asset.

For an optional four-process smoke test, start a **fresh, disposable** local development network, save the genesis hash printed by initialization, and run:

```sh
node contracts/asset-templates/devnet-smoke.mjs TRUSTED_GENESIS 18545 18555 18565 18575
```

The script registers disposable keys, submits a reviewed deployment and two fixture transfers, then compares receipts and runtime on all four loopback nodes. One transfer must revert without logs because it exceeds the balance. This is not independent validation by geographically separate operators. Do not run it against a devnet you intend to preserve or use its assets outside QA.
