# 04 — Integrations: SDK, contracts and merchant payments

## Native TLV

Form a typed intent with [the TALVA wire format](../../protocol/transaction.md).
Use an explicit network domain, correct genesis, full account identifier, fresh
nonce and expiry; bind destination, units, fee bounds and all operation data.
Treat malformed inputs as invalid, do not coerce them into amounts. Response
status at submission is pending. Match the returned receipt to the signed
transaction id and expected transfer before crediting.

The [TypeScript SDK](../../packages/sdk/README.md) and
[deposit reconciliation example](../../examples/exchange/README.md) can be
run against disposable local state. A short EVM handle alone is insufficient
for a native address. Stock wallets relying on Ethereum EOA signatures are
not authentication clients for TALVA.

## Contracts and test dollars

Use the [contract walkthrough](../../contracts/README.md). The test token
TTUSD is distinguished by execution chain, genesis, verified registered
contract address, and code identity. Display names and symbols are not
identity. A sponsor may pay in TLV even when execution reverts. The tested
merchant transfer and reimbursement are performed together by the test
contract on success; that does not generalize to arbitrary ERC-20s.

For token template selection and unsigned requests, see [Asset Studio](11-asset-studio.md).

## Merchant checklist

1. Generate a specific, expiring invoice with exact asset, recipient and units.
2. Require verified chain identity and a successful matching payment receipt.
3. Keep customer-visible states distinct: awaiting, observed, confirmed, failed.
4. Treat callback delivery as repeatable. Authenticate the webhook, deduplicate
   by payment identity and verify details against independent ledger data.
5. Reconcile receipt before giving credit. A UI status, token symbol, webhook
   alone, or HTTP success does not settle a payment.
6. Keep withdrawal signing separate from the web checkout.
7. For an EVM failure, reconcile fee/nonce effects separately from token effects.

Do not use the local signed webhook or test stablecoin for live billing. No
listing, external exchange relationship, audited production integration, or
issuer partnership is represented by these examples.
