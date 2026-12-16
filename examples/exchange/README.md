# Native TLV deposit reconciliation example

A demonstration for an exchange that controls its own registered full-length account. It consumes a known native transfer transaction hash, checks amount and destination against two local validator RPCs at the same pinned genesis, and stores a unique receipt. It does not scan every block, fulfill an order, claim cryptographic light-client assurance, hold a private key, publish to an exchange or implement withdrawals.

Obtain the actual devnet genesis from your configured local validator before using a trusted pin, and locate a native transfer with `node scripts/live-proof.mjs` or your test transaction. Use only generated development keys:

```sh
node examples/exchange/reconcile.mjs .local/genesis-pin.txt <tx-id> <recipient-id> <expected-atlv> .local/deposits.sqlite
```

Run it twice: the first pass returns `new_credit: true`; the second returns `false`. The checks assume RPC receipts accurately reflect the chain; cohosted dev nodes are not independent custody witnesses. Deployments need an authenticated finality verifier, a safe scanning cursor, quarantined disagreement, separated watch and withdrawal authorities, independently reviewed fee/nonce policy, and fault-tested external reconciliation.
