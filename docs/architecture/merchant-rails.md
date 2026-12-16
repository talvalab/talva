# Talva Pay: future terminals and card programs

**Design decision only.** Keep merchant integrations optional and outside consensus. This note adds no terminal, issuer, acquirer, card, payment endpoint, exchange route or fiat service. No partner, approval, certification, supported territory or launch is implied. Ordinary wallet transfers must work without Talva Pay.

## Three products, three trust boundaries

| Future product | Who approves spending? | What the merchant receives |
| --- | --- | --- |
| Direct TALVA checkout on a phone or physical terminal | The payer reviews the exact invoice and signs in their own wallet. The terminal never has spending keys. | The specified on-chain asset at the merchant's own address. No implicit conversion. |
| Accept existing payment cards | An approved device and acquiring arrangement route the card transaction through the chosen network for an authorization decision. | A fiat receivable, reconciled to a payout under the acquiring agreement. No TALVA transfer is implied. |
| TALVA-branded virtual or physical card | A separate issuing program with an eligible issuer, sponsorship where needed, issuer processor and agreed authorization controls. | The normal card acceptance flow at participating merchants. The shop need not run a TALVA node. |

A merchant can offer multiple methods on one screen without sharing keys, account ledgers or settlement rules. Accepting cards does **not** grant the right to issue one. An NFC radio or a QR reader alone does not provide EMV card acceptance.

## Direct checkout: extend the pilot, not its trust claims

The [existing local library](../../services/payments/README.md) demonstrates **devnet TTUSD** only, not fiat, USDT or a redeemable balance. Native TLV support would need its own reviewed asset and receipt profile. The unsigned demonstration QR is not an authenticated purchase request.

1. The merchant creates one invoice for the selected attempt. A short QR references a detached signed invoice. Authenticate the checkout and independently pin the merchant's ML-DSA-65 invoice key, network, chain ID, genesis, exact asset identity and recipient. Never trust a key or display label supplied by the QR. Keep payer information off the public pointer.
2. Check invoice ID, payer, positive integer base units and the validity window. Review can start at `issued <= head < expiry`; a matching inclusion through the expiry height counts. Show the merchant, asset, amount, network and fee separately before the wallet asks for explicit approval. Neither an invoice signature nor login authorizes spending.
3. Bind the exact transaction ID to the invoice once. A signed message, broadcast, wallet screenshot or webhook is **not** settlement. Missing evidence stays `unknown`; a verified matching revert is `node-reported-failed`. A matching success from the configured reader is only `node-confirmed / trusted-node-only`. Never treat the present pilot as an independent proof.
4. Reserve `chain-confirmed` for a future independently verified finalized commitment to the invoice digest and its exact result, including payer, merchant, asset, amount and inclusion height. A timeout is not a decline. Reconcile finalized history before expiring an unpaid attempt; route ambiguous, duplicate, late or incorrect transfers to review, not automatic retries.
5. A refund is a **new** merchant-approved transfer to an independently verified return address, linked to the original receipt. Never infer it from a sponsor or callback. Keep it pending until its own confirmation. The original transaction remains final.

## Card acceptance: no single “paid” flag

Use a separate, approved terminal integration. Isolate the card reader, kernel and processor environment. Only opaque, scoped references and necessary reconciliation data cross into the merchant application. Never put card numbers, track data, PINs, security codes, cardholder records or payment credentials on chain, in invoices, analytics, public explorer data or wallet logs.

| Observation | Merchant interpretation |
| --- | --- |
| Request sent, no conclusive processor response | Pending or unknown. Query by the original reference; do not charge again or silently switch to QR. |
| Authorization approved or declined | Approval is permission up to the authorized amount, not settlement. A definitive decline ends that attempt. Treat an unsupported partial approval as an exception. |
| Capture accepted | Submitted for clearing, not proof of deposited funds. Record the captured amount separately even for a combined sale. |
| Settlement reported, then payout matched | Reconcile presentments, currency, fees, adjustments and net deposit. Mark payout reconciled only against independent account evidence. Later disputes remain possible. |
| Cancellation or return | Request an authorization reversal for an uncaptured hold, a void for an eligible unsubmitted item, or a linked refund for a captured or settled sale as the processor allows. A request is not proof of release or completed credit. |
| Dispute or chargeback | Record a separate case, evidence deadline and compensating entries. Never erase the sale, automatically issue a second refund or reverse a blockchain transaction. |

These are business meanings, not a universal network API. Map each processor's actual statuses and permitted transitions before use. Select a documented goods-release policy separately from settlement; approval alone must never unlock irreversible on-chain value.

## Issuing: separate funding from spending

Start any future feasibility study with a **prefunded fiat** model, not real-time sales from a user's wallet. The issuer-side ledger would reserve available funds at authorization, reconcile clearing against holds, release unused holds and handle delayed presentments, refunds and disputes. A disconnected wallet is never a source of credit. Cardholder controls would include activation, freeze, limits, replacement and dispute support.

Any optional conversion would be a separate, explicitly accepted transaction with its own provider, quote expiry, rate, fees, finality and failure handling. No implicit market orders, automatic wallet debits, reusable signing mandates or assumed one-to-one exchange rates. Do not count pending crypto transfers as spendable card balances. A fiat refund does not automatically repurchase tokens.

## Proposed interfaces (no implementation)

- **Checkout:** create an order and one active attempt identified by merchant, order, attempt, rail and idempotency key. Bind the immutable amount to an asset and base-unit scale or to a fiat currency and minor-unit scale. Never use floating-point arithmetic. Reusing a key with different terms is an error.
- **Rail adapter:** start the selected attempt, query status and ingest authenticated evidence. Expose cancellation and refund capabilities separately. Keep issuer authorization outside the merchant adapter. No common method grants a wallet signature.
- **Reconciliation:** persist source, tenant, unique event ID, attempt, original reference, amounts, evidence level and timestamps. Deduplicate both events and economic effects. Commit the journal and fulfillment outbox together. Recover from crashes by querying the same attempt. Quarantine conflicting or out-of-order evidence until resolved. Fulfill an order once even if two rails later report success.
- **Returns:** atomically reserve refund capacity before submission. Pending plus completed refunds must never exceed the eligible original amount in that asset or currency. Reconcile open disputes first. On timeout keep the reservation until authoritative resolution. Separate maker and approver for exceptions.

## Before implementation or any pilot

1. **Direct:** approve a specific asset, invoice commitment and independent verification design. Test tampered QR, stale nodes, lost acknowledgements, restart, duplicate receipts, expiry boundaries and refund races with disposable assets only.
2. **Acceptance:** select a jurisdiction and acquiring model, establish responsibilities, verify applicable device approvals and end-to-end integration testing, review PCI scope and test reversals, duplicate capture, offline failure and payout discrepancies in an authorized sandbox. Disable offline approval by default.
3. **Issuing:** separately establish eligibility, issuer and sponsorship arrangements, processing, reserves, safeguarding, onboarding, fraud controls, privacy, disputes, operational support and relevant local review. Test lost cards, late clearing, insufficient funds and refunds before considering any limited pilot.
4. **All paths:** require independent security review, reconciliation and incident drills, explicit owner authorization and any required external approvals before real activity. Stop new attempts without disabling existing reconciliation or returns.

### Primary references for future design review

- [EMVCo: Level 3 terminal integration testing](https://www.emvco.com/news-publications/what-is-level-3-terminal-integration-testing/) distinguishes device interfaces, kernel logic and end-to-end integration.
- [Visa Partner: partner types](https://partner.visa.com/site/partner-types.html) distinguishes issuing banks, processors and program roles.
- [Visa Acceptance: transaction types](https://support.visaacceptance.com/knowledgebase/knowledgearticle/?code=000002897) illustrates reversals, voids, captures and refunds. It is an example, not a processor contract.
- [Mastercard Rules: definitions and sponsorship](https://www.mastercard.com/content/dam/mccom/shared/business/support/rules-pdfs/mastercard-rules.pdf) describes BIN sponsor and sponsored program roles. Recheck the then-current regional and program requirements before selecting any route.
