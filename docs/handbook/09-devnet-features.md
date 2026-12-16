# 09 — Devnet features

**Private development only. Use disposable keys and test TLV.** Neither a public
node nor a payment service is started by these instructions. The owner reserves
public launch; nobody should start a public network from this identity.

| Feature | Testable entry point | Boundary |
| --- | --- | --- |
| Safe Send | [Consumer contracts](../../contracts/consumer/) | One deliberate escrow, exact beneficiary, finalized-height policy and separate return-only authority to a fixed cold account. Does not reverse completed payments or include a proof-backed watcher. |
| Talva Pay | [Payment library](../../services/payments/README.md) | Pin the merchant key separately. Exact invoice, chain, asset, destination, amount and expiry are authenticated. Settlement is a trusted-node observation, not an independently verifiable receipt or wallet/QR integration. |
| Recovery Drill | [Native recovery drill](../../apps/wallet-desktop/RECOVERY-DRILL.md) | Local offline restore of a disposable backup and expected public address. No signing or broadcast. Not proof of guardian-policy recoverability. |
| Spend Pass | [Spend Pass contract](../../contracts/policy/README.md) | Fixed delegate and beneficiary, funded allowance, per-day limit, expiry, revocation and return of unspent funds. No access to the rest of the wallet. |
| Split Pay | [Web preview and local runner](split-pay.md) | One atomic call to 2–8 registered recipients. Equal, exact, percentage or checked work shares. Setup costs extra. The work budget uses existing test TLV. |
| Independent Mode | [Observer CLI](../../services/network-observer/README.md) | Read-only, source failover using configured application and CometBFT genesis pins. Not a validator onboarding wizard, transaction relay or cryptographically independent finality proof. |

## Owner Console

See the [23-view operator guide](owner-console.md) for signed site controls,
recovery, finance, analytics and the static staging workflow.

Use the [private, local runbook](../../services/control-plane/README.md), not a
route on the public website or explorer. The owner has visibility into the
observed network and company accounting. This does **not** give authority to
access private user information, take user funds, or rewrite finalized history.

Keep these three quantities separate:

1. **Accrued protocol fees:** cumulative amounts classified by protocol rules.
2. **Company fee pool:** the current protocol bucket, not an assumed spendable wallet.
3. **Treasury balance and authorized outflow:** a separately identified watched
   account, with custody and spending controlled by separate approvals, not by login.

Signing in does not authorize withdrawals. Reviewing a proposed outflow
does not transfer funds.

## Token and treasury controls

- [Issuer toolkit](../../contracts/issuer-toolkit/): prepare and inspect a test
  issuance plan using exact chain genesis, address, runtime identity, token
  metadata and issuance limits. A symbol is not a token identity. A preview is
  not a signature, an authorization to mint, or certification of an issuer.
- [Treasury liquidity policy](../../services/liquidity-policy/README.md):
  project-owned test TLV only. Approve specific recipients and routes,
  enforce the remaining reserve and gross fee-inclusive operation/day bounds,
  and require a fresh signed operator snapshot. It neither spends nor reserves
  funds, contacts exchanges, or limits how customers use their own assets.
- Wallet creation, signing and recovery keep private material native. Verify
  the pinned genesis with a trusted local source, check fixed recipient/asset
  information before signing, and review token identities independently.
- The local submit limiter bounds work before processing requests. A public
  deployment still needs separate P2P and edge abuse controls, trusted peer
  policy, and load testing. No signed action is authorized by the limiter.

## Safety and performance gates

Keep the current BFT protocol while measurements isolate application costs.
This iteration does not alter genesis, quorum, signer algorithms, fee splits,
transaction bytes or successful committed state roots. It does not turn the development
registration grant into a real allocation. Before a protocol change, compare a
representative dataset under sustained mixed load, including full history and growing EVM
storage. Record p50/p95/p99 finality, CPU/memory/disk, and byte-identical replay on
independently operated nodes, including partition and restore. Separate state-copy
microbenchmarks from latency, throughput and consensus-security results.

Before production, require an independently verified settlement/proof design,
real Windows/Chrome install and recovery checks, independent custody/release
keys, consistent fee reconciliation, and independently operated validators.
See [release gates](../operations/launch.md) and [verification](../verification.md).
