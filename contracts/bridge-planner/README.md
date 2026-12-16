# Bridge route planner

Plan a proposed connection between two **public EVM token contracts** before selecting or implementing a bridge. This offline tool produces a disabled configuration with fingerprints for separate review. It does not connect to a node, verify a proof, inspect deployed code, sign, deploy, or move assets. The example contains invented values, not actual devnet identities. No authority, balance, endorsement, stablecoin reserves, or issuer approval is inferred from a successful plan.

Run from the repository root:

```sh
node contracts/bridge-planner/cli.mjs plan \
  contracts/bridge-planner/example.pins.json \
  contracts/bridge-planner/example.request.json

node contracts/bridge-planner/cli.mjs review PINS.json REQUEST.json EXPECTED_POLICY_FINGERPRINT
node --test contracts/tests/bridge-planner.test.mjs
```

1. **Retain and review the pins independently.** Both endpoints need an exact chain ID and genesis hash, token and bridge-adapter addresses, SHA-256 hashes of the corresponding runtime bytecode, and matching decimals. Hash decoded bytecode bytes, not text or a block explorer URL. The two chain IDs and genesis hashes must differ. Lowercase hex is required; contract addresses start with `0x`, while digests do not. Tickers, names, and logos are not route identities. An adapter or token proxy also needs a separate review of the implementation, upgrade authority, and change policy; pinning proxy bytecode alone does not pin its behavior.
2. **Choose bounded movement.** The draft assumes lock-before-mint outbound and burn-before-release on return, scoped to one segregated route. It requires explicit minimum, maximum, rolling-window, and outstanding limits, in exact base-unit strings; the window is 60 seconds through seven days. The draft records a finalized-block proof requirement and an additional block buffer separately for each endpoint. Choosing a buffer is not a substitute for implementing and independently validating finality.
3. **Separate control.** Specify 3–15 distinct 32-byte public admin identity fingerprints and a strict majority threshold, plus 1–15 different pause-only fingerprints. These entries have no on-chain permissions. Activation needs independent governance review, with delayed unpause and upgrades, and checks that pause-only operators cannot move assets.
4. **Compare the canonical output.** Retain the reviewed `policyFingerprint` independently from the request and use it in `review`. The digest is not a signature. Only schema and equality are checked; even identical files supplied by the same party do not establish provenance. `routeIdentity` deliberately excludes mutable limits and runtime versions: a policy update must not reset replay protection. A future migration to a different adapter changes identity and must explicitly drain or reconcile old custody and retain replay history before traffic resumes.

Activation is intentionally absent. A future implementation needs a chain-specific finality verifier on both legs; atomic consumption of a unique source event in the correct route and direction; verified locking, issuance and release accounting; reconciliation under pause, replay, chain interruption, and upgrades; independent audit; and a separate test-network rehearsal. It must check the supply of a specific wrapped asset and cannot imply redeemability or justify using a known issuer's name. Native currency, conversion between different decimals, shielded assets, messages, liquidity routing, arbitrary minting, and real funds are outside this planner.
