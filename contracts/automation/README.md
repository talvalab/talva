# Talva DAO and Talva Intent

These modules use native test TLV on `talva-devnet-1`. They exercise two financial actions. Talva DAO allocates a finite development budget by vote. Talva Intent releases prefunded installments within fixed block windows. Both run on chain ID 771811 and use the registry in [DevnetAccounts](../consumer/DevnetAccounts.sol). Every controller and payout endpoint must be a registered plain account. No arbitrary call data, token allowance, upgrade key, public network endpoint or company permissions are exposed.

## Run locally

Use Node 24.24.0 from the repository root with the locked contracts dependencies installed. These commands need no node, wallet or network connection.

```sh
node --test contracts/tests/automation*.test.mjs
node contracts/automation/demo.mjs
```

The in-memory EthereumJS fixture runs the compiled Shanghai EVM bytecode, models the registry with synthetic handles and advances the block header manually. It checks the two-day ballot, seven-day delay, payout at maturity, missed windows and end-of-term refund without waiting for real days. It supplies no native transaction signatures or consensus evidence.

### Four-validator rehearsal

Run only on a fresh private devnet using the [local setup guide](../../docs/operations/devnet.md). Leave `make devnet-up` running. In another Bash terminal, read the expected genesis digest from the initializer you launched. Confirm it against the newly generated genesis files before submitting anything.

```sh
read -r -p 'Genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
node contracts/automation/live.mjs --disposable
```

The default loopback application ports are 18545, 18555, 18565 and 18575. For a manually launched devnet whose four `talvad start` processes all use `--offset 600`, prefix the above Node command with `TALVA_DEVNET_OFFSET=600`. Use the same isolated home for initialization and the four indices 0–3. Stop and discard the devnet when finished.

The command consumes **13 disposable registration grants** and signs all calls, including getter calls, with locally generated, in-memory ML-DSA-65 keys. It compares transaction receipts, charges, nonces, credited balances and contract data across the four local node APIs. It leaves the DAO's five test TLV locked on this disposable chain. The script neither retains keys nor waits for the ballot to end. Use the sandbox for the post-delay and close paths. The live script also runs two installment payments, checks replay rejection and revokes the third payment. If a call times out, inspect its receipt before considering any retry. A revert can still consume gas. Nothing in this directory provides independent finality verification, an external security audit or production custody.

## Talva DAO

Use `buildAutomation().TalvaDAO` from [artifacts.mjs](artifacts.mjs) for the ABI and creation code. Use native SDK operations and derive EVM handles with `handle(registeredTalvaID)`. All values are integer atlv, where 1 TLV equals 10¹⁸ atlv. The [live runner](live.mjs) shows constructor encoding, calls, event extraction and the proposal ID calculation.

1. The sponsor creates a contract with nine distinct registered voters, a positive individual payout cap and a one-time deposit of at least the cap. The sponsor cannot be a voter. The term lasts 90 days.
2. A member calls `propose(recipient, amount, briefHash)`. The recipient must be separate from the council and sponsor. Use the digest of a unique, publicly available grant brief. The contract records the digest and does not host the document. Compare the published bytes and the full Talva identities before voting. Each proposer can submit once per voting period. Cancel with `cancel(id)` only before anyone votes. A digest cannot be reused, even after cancellation.
3. Check the exact payee, amount, dates, contract and brief. Each voter may call `vote(id, true)` or `vote(id, false)` once during the two-day window. The proposer receives no automatic vote. Votes are public and final. The fifth yes vote reserves the amount immediately. It reverts when another grant has already reserved the money. The approval threshold applies to the full roster regardless of abstentions.
4. The timelock runs for seven days **after voting ends**. During the following two days, any registered plain account may call `execute(id)` to pay the fixed recipient exactly once. The execution end is exclusive. A payment requires a submitted transaction.
5. If the window closes unused, call `releaseExpired(id)` to return the reservation to the available budget. The contract rejects proposals that cannot complete by the end of the term. Once the term ends, anyone registered can call `close()` to return all unused principal, including expired reservations, solely to the sponsor.

Before closing, the original principal equals the sum of `available`, `reserved` and `disbursed`. A payment cap applies per grant. The fixed 5-of-9 test policy cannot prove individual voter independence, detect shared control or replace lost council keys. This contract has no access to company accounts, genesis reserves, protocol governance, validation or software upgrades. Different disposable networks can share a numeric chain ID. Pin the full genesis and deployed instance independently.

## Talva Intent

Use `buildAutomation().TalvaIntent` for the ABI and creation code. Anyone registered may create the contract without funding it. The deployer has no special rights. An owner opts in through a signed call.

```text
open(nonce, executor, recipient, installment, start, interval, expiry)
execute(owner, nonce, slot)
revoke(nonce)
expire(owner, nonce)
```

- Distinct owner, executor and beneficiary handles are required. A nonce starts at 1 and advances exactly by one per owner within the deployed contract. Keep the chain transaction nonce separate from this schedule identifier.
- Heights are integers. Start must be in the future, the interval positive, and expiry at most 2,592,000 blocks from creation. The duration must contain 1–256 whole periods. Deposit exactly `installment × ((expiry − start) / interval)` atlv at creation. Each owner controls only their own schedules.
- Only the named executor can send the transaction for the current zero-based slot. Slot `i` starts at `start + i × interval` and ends just before `start + (i + 1) × interval`. No retry of a paid slot or catch-up for missed slots is allowed. An executor cannot change the destination, redirect funds or accelerate a later payment.
- For example, with start height 110, interval 10, expiry 140 and a 100 atlv installment, deposit 300 atlv. Slot 0 spans heights 110–119. If it was missed, slot 1 can still pay 100 atlv at height 120. Any remainder goes back to the owner on revocation or expiry settlement.
- Call `revoke(nonce)` as owner at any time before closure. At or after expiry, any registered caller can trigger the refund to the owner with `expire(owner, nonce)`. The last payment closes a fully drained schedule. A missed slot leaves principal for an explicit refund. Within one block the actual transaction order determines whether a payment preceded a revocation.

A registered account must submit every scheduled action and pay its gas. No background service, credential storage or promise of timely execution is included. The operator can miss or withhold an installment. Funds cannot be returned to an alternate address if owner access is lost. Review the full recorded terms before relying on a schedule.
