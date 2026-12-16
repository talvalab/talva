# Treasury liquidity preview · isolated devnet

Read-only policy checker for one explicitly configured **company treasury** source
on `talva-devnet-1`, with a pinned genesis and native test TLV only. It has no
HTTP routes, wallets, exchange connectors, signing credentials, balances belonging
to customers, order execution, tokens/stablecoins, or a transfer API. A venue ID is
an internal name paired with an exact approved test-network recipient, not discovery
of an external exchange. Configuration is copied at creation, with a policy revision
and digest; creating a different configuration is a separate deployment decision.

## Input and decision

- Pass `createLiquidityPreview(policy)` an offline configured source account,
  immutable per-instance venue/recipient list, dedicated snapshot verifier public key,
  minimum projected reserve, maximum gross debit per move, maximum gross debit per
  UTC calendar day, and network/genesis/revision/asset binding. Amounts are exact
  unsigned base-unit decimal strings.
- Supply an attestation over `snapshotMessage(snapshot)` signed by the explicit
  ML-DSA-65 public key in that policy. It must describe the configured company's
  settled balance, all pending gross debits not already reflected in the balance
  (even from earlier days), and gross debits executed or reserved for the selected
  UTC day, counted once. Snapshot also binds the observed height and block hash.
  A different scope, invalid signature, missing/future value, age at least 60
  seconds, or another UTC day is rejected. **The verifier authenticates the
  operator's attestation; a signer assertion is not an independently verified
  chain proof, external balance, or guarantee against stale/false reporting.**
- A preview never executes or reserves funds. It checks the proposed amount plus
  its explicit maximum fee against both caps and subtracts pending debits and the
  proposed gross amount before checking the reserve floor. The output is bound
  to the policy, snapshot and exact route with a short-lived preview digest,
  never executable and expiring no later than snapshot expiry or midnight UTC.

Before any future funds integration, use an independently reconciled snapshot
producer with a trusted finality source, monotonic durable anchor, and separate
attestation and treasury authorities. Use a transactional reservation ledger,
duplicate/restart/reversal tests, threshold approvals with the exact network,
genesis, asset and recipient, and revalidate immediately before execution.
Concurrent preview calls do not prove combined budget capacity; that limit is
only a hypothetical calculation until an atomic reservation workflow exists.

```sh
node --test services/liquidity-policy/liquidity.test.mjs
```

Tests use dedicated ephemeral keys and synthetic company ledger state only.
