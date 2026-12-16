# Talva issuer toolkit (private developer preview)

This is an offline tool for the pinned TALVA devnet TTUSD contract. It does not create a wallet, send a transaction, sign an issuance or introduce a public token registry. It will not accept an arbitrary token ticker or a custom bytecode/metadata file. TTUSD is not USDT, does not represent USD, and has no backing or redemption. Use disposable test identities only.

From repository root after the contracts dependencies are bootstrapped:

```sh
node contracts/issuer-toolkit/cli.mjs plan TRUSTED_GENESIS REQUEST.json > PLAN.json
node contracts/issuer-toolkit/cli.mjs check TRUSTED_GENESIS PLAN.json SNAPSHOT.json
node contracts/issuer-toolkit/cli.mjs mint-preview TRUSTED_GENESIS PLAN.json SNAPSHOT.json MINT.json
node --test contracts/tests/issuer-toolkit.test.mjs
```

- **Plan:** request fields are `network` ("talva-devnet-1"), `chainId` (771811), `genesis`, `deployerId`, decimal-string `deployerNonce`, three ordered full `governorIds`, and `metadata`: `name` ("Talva Test USD"), `symbol` ("TTUSD"), `decimals` (6) and decimal-string `outstandingCapBaseUnits` ("1000000000000000"). The genesis pin comes separately from your trusted initialization, never from a forwarded file or arbitrary node. The predicted address is tied to the exact deployer and nonce; any intervening transaction can invalidate it. Check each full ID and nonce out of band. Approve the fingerprint and retain the plan on a separate trusted device before any execution.
- **Check:** supply the independently retained plan and reviewed snapshot from the operator's own finalized development data. Snapshot fields: `network`, `chainId`, `genesis`, `token` (0x-prefixed), `runtimeCode` (full 0x-prefixed), `metadata` as above, `metadataHash`, `height`, `deploymentHeight`, `deploymentTxId`, `deploymentSender`, `deploymentContractAddress`, `deploymentReceiptStatus` ("success"), `deploymentReceiptKind` ("evm-create"), ordered `governorIds`, and decimal strings `supplyBaseUnits` and `issuerNonce`. A match checks address, bytecode and metadata, including both exact constructor immutables and reviewed governor list. It is not an independent check that the snapshot is genuine, that the issuer is a particular business, or that a token has reserves. A self-declared snapshot does not become trusted by matching the file format.
- **Mint preview:** additionally provide snapshot `recipientId`, authenticated `recipientRegistered` and `recipientEligible`, and `paused`. The request contains `recipientId`, decimal-string `amountBaseUnits` and last valid block `expiry`. Only use a same-height snapshot, preserving full identities, exact cap and remaining headroom. The cap is outstanding supply, not lifetime issuance; burns can reduce outstanding supply. Review the exact digest independently before the required two distinct ML-DSA-65 authorities approve it. The console deliberately emits no signatures. Changes to nonce, settings or governance require a refreshed independent review; the chain rechecks authority and state if a separately authorized operation is ever submitted.

Never identify a token using name, ticker, logo or a screenshot. The minimum unique identity is the exact genesis and contract address; confirm immutable deployed runtime against the independently approved release and validate the actual source of the deployment and state evidence. The toolkit contains no remote calls or submission interface. A real wallet display, distributed approval ceremony, verified light client and public issuer onboarding are separate work.
