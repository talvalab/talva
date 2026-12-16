# Talva Pass (devnet only)

A public, valueless collection and application-scoped guest permission primitive.
This is **not ERC-721 or ERC-1155**, a wallet login API, an anonymity feature, an
NFT marketplace, or a payment agreement. The `Transfer` event and ownership
readers are convenient for a TALVA indexer, but no standard ERC approval,
receiver callback, metadata URI or interface discovery is advertised.

Deploy the constructor with no arguments on devnet chain ID 771811 from a
registered native ML-DSA-65 account. The contract checks the TALVA PQ account
registry. A client must additionally pin the exact devnet genesis and contract
runtime before interpreting any output. A chain ID on its own is not identity.
The bound issuer may mint up to 256 unique, nonzero item digests per collection.
That digest is immutable bytes, not a rights claim, an image server, or proof
of uniqueness across collections. Pin the specific collection as well as the
item ID. Don't put personal data into a public collection or challenge.

## Ownership and guest use

- A current registered owner can grant exactly one registered guest a specific
  application and action, through an explicit block height. At grant time the
  last usable height must be in the future and no more than 86,400 blocks away.
  Activity includes the last usable height; no human time duration is promised.
- A grant may be revoked, or replaced with a new grant. Ownership transfer
  clears any prior grant in the same transaction. The guest never receives
  ownership, approval, the ability to delegate, or a withdrawal capability.
- `canUse(tokenId,user,appScope,action)` is a contract view for integrated EVM
  consumers. `useGrant` retrieves the raw recorded grant, even if it expired.
  Treat it as data, not authorization.
- A registered guest may submit `exerciseUse(tokenId,appScope,action,challenge)`
  and get a `UseExercised` event only if the grant is active and exactly
  matches that authenticated participant, app and action at execution.
  The event does not itself sign into an app, consume an off-chain entitlement,
  grant a credit, or prove the grant remains active at a later height.

An app must define and pin its own versioned 32-byte scope and action naming
domain, mint a cryptographically random challenge tied to its intended origin
and session, and atomically consume it at most once. A guessed or copied
challenge in a later on-chain receipt is not a new authorization. Verify the
genesis, chain, exact audited contract runtime/address, successful receipt,
guest account and indexed event fields, and the exact short-lived issued
challenge before granting one off-chain result. A receipt proves a past
authorization, so implement fresh review or separate short session expiry
where later revocation must terminate ongoing access.

## Local verification

From the repository root after bootstrapping the pinned dependencies:

```sh
node contracts/talva-pass/compile.mjs
node --test contracts/tests/talva-pass.test.mjs
# Start a fresh four-validator loopback devnet first. Supply its independently
# confirmed initialization fingerprint (not one learned from an external RPC).
node contracts/talva-pass/devnet-smoke.mjs TRUSTED_GENESIS 18545 18555 18565 18575
```

The live helper creates disposable keys in memory, deploys the test contract,
then checks mint, scoped use, rejection for a different app/action/account,
revocation, expiry and revocation on transfer against four local validators.
It does not exercise external wallets, disconnected validators, a public net
or production proof verification.
