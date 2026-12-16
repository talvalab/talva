# Safe Send and Split Pay | TALVA devnet experiments

Native TLV only. These are opt-in development contracts, not enabled wallet features, not audited releases, and not for real funds. Never deploy them to a public network. No bridge, token allowance, custodian or owner console authority is needed.

## Safe Send

Create one contract with payable principal, a payout address, a separate return-only actor, a fixed cold return address, and a delay in blocks. These four roles must be distinct registered plain PQ accounts. The immutable height is the inclusion block plus the signed delay (3 to 2,592,000 blocks). Independently verify the bytecode, exact addresses and terms before authorizing funding.

- Below that height, only the return actor may return the full principal to the original cold address. Neither the actor nor the sender can choose another destination.
- At or above that height, anyone may pay the execution fee to settle to the original payout address; returning is no longer possible. No keeper is required, and nothing pays out automatically.
- A mined outcome ends the intent irreversibly. The pending escrow remains unchanged if the destination can no longer receive. Output handlers and contract wallets are unsupported.
- A block delay is not a wall-clock promise. A pending cancellation is not a completed return: it must be included below the cutoff. There is no notification or finality-proof watcher in this package, no replacement key authority, and no ability to reverse a completed transfer. An early return can block the intended payment; choose and independently protect the return key.

## Split Pay

Deploy once, then call `split` with 2–8 distinct registered plain PQ recipient addresses and explicit positive integer amounts in atlv. Attach exactly their sum as native value. The sender cannot be a recipient. All recipients are validated before payout. EVM atomicity means all shares and logs are committed or all are rolled back; transaction fees and a sender nonce can still be consumed on a revert. No exchange, percentage, fee tax, recurring instruction, arbitrary callback or partial retry. This is one atomic distribution, not an idempotent invoice API. Wait for a receipt before considering any retry.

### Run an exported split

The Split Pay page prepares an unsigned plan with exact integer amounts in atlv.
It cannot sign or choose the node or contract. The runner signs with a new,
in-memory ML-DSA-65 test sender and accepts only registered local recipients.
No wallet balance, vault file, passphrase or production asset is used. Review
the file, addresses and amounts independently before invoking the command.

Install the locked dependencies with `npm ci --ignore-scripts --prefix contracts`
and run a fresh loopback devnet. Set `TALVA_GENESIS` to its trusted application
genesis hash. The runner defaults to `http://127.0.0.1:18545` and accepts
`TALVA_RPC` for an alternate numeric loopback port. With Node 24.24, from the
repository root, choose one of these commands.

```sh
node contracts/consumer/split.mjs --demo
node contracts/consumer/split.mjs --plan split.json
node contracts/consumer/split.mjs --plan split.json --contract "$SPLIT_CONTRACT"
node contracts/consumer/split.mjs --status split.json
```

- `--demo` registers three throwaway recipients and a fresh test sender, deploys
  SplitPay and pays 0.1, 0.2 and 0.3 TLV in one call. Its output includes the
  exact plan, the contract address under `payment.contract`, all setup
  transaction IDs and fees, and the separate split receipt summary.
- `--plan` uses the reviewed export instead of demo shares. It registers a
  throwaway sender and deploys SplitPay unless you pass a previously verified
  lower-case `0x` contract address on the same genesis. Reuse requires an
  exact match to the locally compiled runtime and zero retained principal.
  Use different amounts when reusing demo addresses for a second distribution.
- A distribution costs one execution fee at 1 atlv per gas, capped at 5,000,000
  atlv. The actual fee depends on the call. Registration and deployment are
  separate setup transactions. Plans reserve room for all three fee ceilings
  in the 100 TLV disposable grant and cap the total at 99.9999999999899 TLV.
- Before submission, an exclusive record under `.local/split-pay/` saves the
  transaction ID, plan and public observations. An identical allocation on
  the same genesis is blocked even if rows are reordered. This is local
  duplicate protection only. A different checkout or device has no such
  record. A plain plan contains no work evidence.
- If interrupted, use `--status` with the original plan. This only reads the
  previous receipt and rechecks balances, nonce, fee and all transfer events.
  Do not resubmit on an uncertain result. Concurrent transfers or subsequent
  changes to the accounts may prevent balance reconciliation. A node
  observation does not independently prove finality.

### Settle one local work round

```sh
node contracts/consumer/split.mjs --round round.json "$COMMITMENT" --contract "$SPLIT_CONTRACT"
node contracts/consumer/split.mjs --status-round round.json "$COMMITMENT"
```

Get the original job fingerprint independently before accepting worker proofs.
The runner enforces the genesis pin, verifies the proofs, recomputes shares and
parses the resulting plan through the same strict SDK path. A second exclusive
record binds the commitment before submission, even if later proofs produce
different amounts. Keep both local records. Use the original proof set to
check status. A commitment alone cannot establish who funded the round or
whether every worker share was included. This rehearsal pays from the
throwaway grant. It creates no TLV and changes no validator or consensus rules.

## Local verification

From the repo root, run `node --test contracts/tests/consumer.test.mjs` (uses the pinned Solidity compiler and an EthereumJS fixture with a simulated TALVA registry). The fixture tests exact height and both boundary orderings. For the opt-in live check, first bring up a **fresh disposable** TALVA devnet with `make devnet-up`. In another terminal set `TALVA_GENESIS` to the exact trusted digest printed by that initialization, and run:

```sh
node contracts/consumer/demo.mjs --disposable
```

The demo consumes five devnet grants, runs pre-maturity and late-return checks, settles actual devnet transactions, verifies exact credits, and compares receipts and credited balances on four local validator APIs. It is not an independent finality proof, production load test or wallet integration.
