# Talva Bridge accounting lab

Run a simulation from the repository root with Node.js 24.24.0. The code uses
two in-memory ledgers and the [planner's](../bridge-planner/README.md) invented
six-decimal token pair. It has no RPC, wallet, native TLV or deployment path.
All identities, signatures and balances belong only to the current process.

```sh
node contracts/bridge-lab/demo.mjs --simulation
node --test contracts/tests/bridge-lab.test.mjs contracts/tests/bridge-planner.test.mjs
```

## The round trip

The demo starts Alice with 100,000,000 example units and Bob with no wrapped
balance. Alice locks 1,000,000 units and pays 2,500 additional units into a
separate fee balance. Bob receives 1,000,000 wrapped units, burns them and
selects Alice as the return recipient. After release Alice has 99,997,500
units. Escrow and wrapped supply return to zero. The lab rejects a duplicate
mint, a release during pause and a duplicate release.

Fees round up to the smallest base unit. Only the lock side pays the
illustrative 25 basis points. There is no separate simulated network gas.
Each action checks the following identities before replacing either ledger.

- Original balances plus locked units and collected fees equal initial supply.
- Destination balances sum to the wrapped supply.
- Escrow equals wrapped supply plus pending mints and pending releases.

Each transition updates one ledger. The cross-ledger checks are assertions
available to the local test harness. A real destination could not safely trust
an operator's copy of remote balances.

## Receipt and control model

1. The lab checks the planner example against its retained policy fingerprint.
   Native execution and independent verification remain disabled. The pins are
   illustrative byte strings. No real code or genesis has been authenticated.
2. A test request binds the session, route, exact endpoint records, direction,
   payee, amount, fee, nonce and expiry. It uses a throwaway ML-DSA-65 key.
   A stale request cannot be replayed after a fresh initialization.
3. Each ledger has a separate simulated three-key committee. Two distinct
   ML-DSA-65 signatures cover the checkpoint and embedded event. Locks wait
   two virtual blocks and burns eight. A virtual block advances the model by
   one second. The two clocks advance separately.
4. The destination verifies the signed payload before consuming a canonical
   event and crediting its recipient in one local transition. A transaction
   has exactly one event at index zero. Replay state is separate per direction.
5. Each originating side applies the fixed per-transfer and rolling-window
   limits. The model caps total collateral including funds in flight.
   Histories stop accepting new outgoing events at 512 per side to bound
   test memory. Stop and discard the lab when that bound is reached.
6. The emergency drill stops both requests and deliveries. After advancing
   both ledgers 12 blocks the operator can resume following reconciliation.
   Pending receipts and consumed identifiers survive this simulated pause.

## Limits

One process controls the synthetic users, checkpoint signers, pause switch and
clocks. There is no independent consensus, verifiable chain finality, real light
client, live custody, reorganization handling, persistence, signed administration
or upgrade procedure. Nothing here can establish remote security. The planner's
administrator IDs have no signing rights in this exercise. No live protocol,
classical transport or production cryptographic dependency is exercised.

A live connection would require independent verification of both networks,
reviewed PQ signatures and authority changes, pinned code identities, auditable
escrow, durable replay protection, and recovery under pause and failure.
If reconciliation fails in the lab, discard the synthetic state and repeat the
test. That procedure must never be applied to real custody.
