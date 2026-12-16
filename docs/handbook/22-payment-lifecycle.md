# 22 — Talva Pay from review to receipt

A payer sees a confirmation screen. The connection drops. Should they pay again?
**Keep the original transaction ID and check the receipt first.** A lost reply
can hide a successful payment. The same rule protects a merchant from crediting
a single transfer twice.

This guide covers the local development software from Neuronix LTD. Use
disposable identities and test assets only. The first exercise needs no
wallet, secret input, running node or network connection. The optional
browser walkthrough uses a fresh [loopback devnet](../operations/devnet.md).

| Goal | Asset and operation | What to keep for reconciliation |
| --- | --- | --- |
| [Divide one payment](#divide-12-test-tlv) | Native TLV through a SplitPay contract call | Original plan, genesis digest, contract, transaction ID and local journal |
| [Collect a specific order](#match-an-invoice-to-one-payment) | TTUSD through a direct or sponsored token call | Verified invoice, merchant policy, order binding and exact transaction ID |
| [Prepare a transfer while disconnected](#handle-a-disconnected-transfer) | One native TLV transfer | Independently agreed terms, original signed file, transaction ID and receiving journal |

A direct wallet transfer needs no merchant service. The merchant pilot supports
only [Talva Test USD](../../contracts/issuer/TalvaTestUSD.sol), a development
token with six decimals and no backing or redemption. Keep its units separate
from [native TLV](../../packages/sdk/index.ts), where 1 TLV equals 10¹⁸ atlv.
[Card and terminal proposals](../architecture/merchant-rails.md) are design work.

## Try the checks without a node

Run these commands from the repository root with [Node.js 24.24.0](../../.node-version).
Start by calculating a 50%, 30%, 20% split. The row numbers stand in for addresses
only in this arithmetic exercise. It generates no payment plan.

```sh
node --input-type=module -e "
import { allocation, format } from './apps/site/split/model.mjs'
const rows = ['50','30','20'].map((value,i) => ({address:String(i), value}))
const { shares, total } = allocation('percent', '12', rows)
console.log(shares.map(n => format(n)).join(' + '), '=', format(total), 'TLV')
"
```

Expect `6 + 3.6 + 2.4 = 12 TLV`. Change `20` to `19` and run it again.
Expect `Percentages must total 100%.` The [calculator](../../apps/site/split/model.mjs) refuses a 99% distribution.
It cannot decide who should receive the remaining 1%.

Next, run the [disconnected demo](../../services/payments/offline-demo.mjs).

```sh
node services/payments/offline-cli.mjs demo
```

Look for `signed-unsettled`, `0.125000000000000001` TLV, expiry `1000` and
`duplicateRecordedAgain: false`. The demo creates fresh in-memory ML-DSA-65
identities and a synthetic account snapshot at height 100. It checks an ML-DSA-65
signature and detects a second copy. No node received a transaction.

Finally, test malformed plans, duplicate credits, altered invoices, stale
snapshots and mismatched receipts. These selected cases use synthetic inputs.

```sh
node --test apps/site/split/model.test.mjs services/payments/merchant.test.mjs
node --test --test-name-pattern="exact signed request|edited fields|signed lifecycle" services/payments/signed-invoice.test.mjs
node --test --test-name-pattern="native offline body|expired, conflicting|malformed or mismatched" services/payments/offline.test.mjs
```

Expect 11, 3 and 3 passing tests respectively at this revision. These checks
exercise application rules. The [verification record](../verification.md)
separately identifies runs that used local validators.

## Divide 12 test TLV

The ordinary Split Pay page previews an unsigned plan. It supports 2–8
distinct registered recipients, excluding the sender. Use full checksummed
`tlvdev1…` addresses. Choose **Equal**, **Amounts**, **Percent** or **Work shares**. For fractional allocations, the largest remainders receive the
leftover atlv, with ties broken by full address. Each share must be positive.
Manually entered work counts are estimates. See the [work-round guide](work-round.md)
to check recorded proofs before distributing a funded budget.

### Optional browser rehearsal

Follow [the private session setup](split-pay.md#review-and-pay-in-a-private-browser-session)
after verifying the genesis digest against your own initializer. The process
registers four throwaway accounts and deploys the contract immediately.
**Keep the private link out of chat, screenshots and logs.** Anyone with
session access can authorize one test payout.

1. Leave the three fixed recipients and their initial percentages in place.
   At the initial 9 TLV budget, expect 4.5, 2.7 and 1.8 TLV. Choose **Review split**, check the genesis and sender, then press **Escape**. Closing the
   review cancels this payout. The setup charges remain.
2. Set **Total to split** to `12`. Review again. Verify all three addresses,
   the contract, the new total and the amounts below. This session caps the
   payout at 20 TLV. Review lasts up to two minutes within a 20-minute session.
3. Choose **Sign & send test TLV** once. The disposable local signer checks
   the account and records the transaction ID before submission. If the reply
   is lost, select **Refresh status** when available and inspect the original ID.
4. Select **View receipt in TalvaScan**. Check `success`, `evm-call`, the
   exact ID and contract, the inclusion height, principal and actual fee.
   Stop the disposable process and validators after reconciliation.

| Recipient | Percent | Test TLV | Exact atlv |
| --- | ---: | ---: | ---: |
| First | 50% | 6 | `6000000000000000000` |
| Second | 30% | 3.6 | `3600000000000000000` |
| Third | 20% | 2.4 | `2400000000000000000` |
| Total | 100% | 12 | `12000000000000000000` |

The [recorded browser run](../verification.md#additional-platform-checks)
observed a fee of 124,018 atlv at height 50. The payout alone debited
`12000000000000124018` atlv. Your height and fee may differ. The ceiling
is 5,000,000 atlv for this call. Registration and deployment have separate
receipts.

[SplitPay](../../contracts/consumer/SplitPay.sol) commits every share together
or rolls them all back. The [runner](../../contracts/consumer/split.mjs)
checks the contract runtime, zero retained balance, ordered `Share` events,
final `Split` event, every recipient credit, sender debit and a single nonce
increment. The nonce is the account's transaction sequence number.
The split CLI checks one node. The [private session](../../contracts/consumer/wallet-pay.mjs)
compares four co-hosted nodes. Neither independently proves settlement.

## Match an invoice to one payment

Suppose two orders request 5 TTUSD from the same payer. Both have the same
merchant, token and amount. The transfer carries no invoice ID. Preserve a
one-to-one pairing in the merchant database so one receipt cannot satisfy both.

1. **Establish the trusted details.** Pin the merchant's ML-DSA-65 invoice
   public key, the genesis digest, the verified token contract and code, and
   the registered recipient. Obtain the expected invoice ID through the
   authenticated checkout. Obtain these values independently of the QR code.
2. **Issue and review.** Use `signInvoice` with a dedicated invoice key.
   The signed packet covers the canonical `talva:pay` URI, key fingerprint,
   version and issue height. Verify it with `verifyInvoice`. Compare the payer,
   amount (`5000000` base units), recipient, token, network `talva-devnet-1`,
   chain ID `771811` and expiry against the order. The payer still decides
   whether to authorize spending. Keep the invoice key, wallet spending
   key and webhook key separate.
3. **Open once.** Call `openSignedInvoice` before offering a payment.
   Use a private, persistent SQLite database for restarts. If the invoice
   already exists, inspect `merchant.get(id)`. A refusal ends the approval
   attempt and leaves the pending merchant row unpaid.
4. **Bind the submitted transaction.** Obtain the ID from the authenticated
   checkout and call `bindSignedCheckout`. A repeated identical binding while
   pending is safe. A different transaction for the same invoice or reuse of
   that transaction for another signed invoice is rejected.
5. **Read the original transaction.** Supply your own trusted node reader to
   `settleSignedCheckout`. Reject client-supplied receipts. Match genesis,
   ID, payer, inclusion height, `evm-call`, token address and zero native value.
   For success the first log must be the token's exact `Transfer` from payer
   to merchant for `5000000` units. Hold partial, late or mismatched payments
   for investigation.

The [signed invoice tests](../../services/payments/signed-invoice.test.mjs)
illustrate the deadline. For an issue at height 6, opening at 7 and expiry at
10, a new review at 10 fails. Inclusion at heights 8 through 10 qualifies.
A lookup at height 11 can still find a timely payment. Missing evidence
leaves the signed order pending. Only the separate unsigned flow offers an
explicit no-receipt expiry decision after scanning through the deadline.

### Separate the merchant amount, sponsor charge and network fee

In the [unsigned QR demo](../../contracts/demo.mjs), the merchant receives
5,000,000 TTUSD base units. On success the sponsor receives a separate 505
TTUSD base units from the payer and pays the actual network fee in TLV.
The [quote](../../services/paymaster/README.md) uses a 500,000 atlv maximum,
one token base unit per 1,000 atlv and a 1% spread. That gives `500 × 1.01 = 505`.
The token charge stays fixed even if execution costs less. These are test
inputs with no market price. On the demonstrated revert, both token transfers
roll back, both nonces advance and the sponsor pays the execution fee.

### Deliver the result once per order

The [merchant library](../../services/payments/index.mjs) stores the outcome
and an outgoing event together. The receiver checks a separate pinned webhook
key, signature, event digest and 60-second timestamp window. Match the receipt and check the event
state before applying a credit. Both failures and successes generate events.
Write the effect and duplicate marker in one synchronous SQLite transaction,
then acknowledge the event ID. Queue external side effects separately.

A lost acknowledgement calls for **retrying delivery only**. Further
`deliver` polls use increasing delays, up to eight attempts in total. Investigate
exhausted events manually. A webhook authenticates the sender's report.
It cannot independently prove a transfer. See the [signed API](../../services/payments/signed-invoice.mjs)
and [merchant integration guide](../../services/payments/README.md).

## Handle a disconnected transfer

The [offline workflow](../../services/payments/offline.md) separates
authorization from submission. The payer and receiver should agree on the
full sender and recipient addresses, genesis digest and exact TLV amount
independently of the transferred file.

```text
Payer online       snapshot     Capture balance, nonce and height
Payer offline      body         Review terms and approve with the native signer
Receiver offline   inspect      Verify the signature and agreed terms
                   receive      Record the transaction ID in the local journal
Receiver online    status       Look up the original ID before any submission
                   submit       Allow one explicitly reviewed first attempt
                   status       Reconcile after interruption without resending
```

A snapshot reserves no balance. Expiry is 900 blocks above the snapshot
height. The fee ceiling is 100,000 atlv. Keep the signed file private because
anyone holding it can attempt submission while valid. The [receiving journal](../../services/payments/offline-journal.mjs)
accepts the first ID for each genesis, sender and nonce. Separate devices
can still receive conflicting transfers.

Use `submit` only after `receive`, an `unconfirmed` lookup, a check that no
attempt was made, and explicit approval of the exact inspected ID. The journal
records an attempt before broadcast. Even a crash before transmission can
leave that marker. Preserve the original file and journal. The [CLI](../../services/payments/offline-cli.mjs)
uses exit code 2 for unresolved `status` or `submit` results and 1 for errors.

A matching [native receipt](../../services/payments/offline.mjs) must show
`success`, `transfer`, the exact transaction ID, sender as fee payer, agreed
recipient and atlv amount, a valid height through expiry, and the expected
fee and gas used. Treat any mismatch as unresolved.

## Decide what to do next

| Observation | Meaning | Action |
| --- | --- | --- |
| Review refused, expired or changed | No payout authorized by that review | Stop. Verify the terms before a fresh review. |
| `signed-unsettled` | Offline signature and terms checked | Keep the original file private. Give no credit. |
| `unconfirmed` | No receipt found and the nonce still matches | Check the journal. A previous attempt rules out another submission. |
| `nonce-unresolved` or `expired-unresolved` | The transfer cannot safely be submitted now | Use read-only status by the original ID. A late lookup may find timely inclusion. |
| `submission-unknown`, split `unknown` or signed checkout `unknown` | Submission outcome or trusted receipt is missing | Preserve evidence and reconcile. Never send a replacement on timeout. |
| `reverted` or signed checkout `node-reported-failed` | The contract call failed | Give no credit. Reconcile fees and nonces separately. |
| Split `observed` or offline `node-observed` | Local node checks matched that operation | Compare the expected debit, credits and fee. Neither result binds a merchant invoice. |
| Signed checkout `node-confirmed` | Merchant row is `finalized` with `trusted-node-only` assurance | Record a single local test result for the bound order. `independentProof` is false. |

For exported splits, use `--status` with the original plan or `--status-round`
with the original work round and fingerprint. Preserve `.local/split-pay/`.
For offline payments preserve `.local/offline-pay/journal.sqlite`. Separate checkouts
have independent records. Later balance changes can obstruct split
reconciliation. Check the original receipt and intervening transactions
before drawing conclusions.

**Cancellation has a cutoff.** Closing a review cannot reverse a submitted
transfer. [Safe Send](../../contracts/consumer/SafeSend.sol) is a separate
escrow chosen before funding. Only its return actor can return the principal
to the fixed cold address, with inclusion strictly before `unlockHeight`.
From that height anyone can call `settle` to pay the original beneficiary.
Neither action happens automatically. Verify the closing receipt.

Finally, [Talva Proof](talva-proof.md) can verify inclusion under its limited
static-validator assumptions. An included call may still revert. Execution,
balances and merchant credit each need their own checks. No exercise here
establishes independent audit, live merchant integration or public settlement.
