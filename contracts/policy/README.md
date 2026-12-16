# Spend Pass · opt-in devnet preview

A depositor funds one immutable contract with native test TLV. One designated
PQ-registered delegate can spend only that escrow, to one designated
PQ-registered recipient. The deposit, spending cap and expiration are fixed at
creation. No other balances, fungible-token approvals, web permissions,
configuration upgrades, polling or automatic payout are granted.

- `spend(sequence, amount)` requires the next contract sequence (starting at
  1), an amount within the remaining escrow and that UTC day's unused cap,
  and inclusion strictly before expiry. Sequence and spend are applied once
  together. An ambiguous RPC acknowledgement is not a reason to replace
  a sequence; reconcile the original transaction first.
- Limits are **UTC calendar day**, not trailing 24 hours. The cap can reset at
  midnight even if a spend just occurred. Consensus block time, not the device
  clock, controls the deadline. Native network fees are separate from principal.
- `revoke()` is available only to the depositor and refunds the exact remaining
  tracked principal to that same depositor (including after expiry). Revocation
  becomes active on inclusion, not when requested. It never reverses a payment
  ordered before it. Deposit, paid amounts and refunded amount are conserved.
  Undeclared funds forcibly sent to the contract are not spendable by this pass.
- There is no UI or automatic recurring payment. The delegate cannot redirect
  the payment. A lost depositor key can strand unspent funds. Use no real keys
  or funds. The chain-ID check narrows accidental deployment; it is **not**
  independent authentication of a network. The integration demo pins genesis
  separately and connects only to the four loopback endpoints.

```sh
node --test contracts/tests/spend-pass.test.mjs
# Separately, on a trusted disposable four-node TALVA local devnet:
TALVA_GENESIS=YOUR_LOCAL_INITIALIZED_GENESIS node contracts/policy/demo.mjs
```

The unit harness tests the exact UTC/expiry boundaries and both included
spend/revoke orderings with a synthetic PQ registry and controlled VM clock.
The separate demo uses actual ML-DSA devnet actions; matching same-host node
observations do not constitute independently verified finality or an audit.
