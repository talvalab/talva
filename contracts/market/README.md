# One-shot OTC settlement experiment

This is a **local execution proof** separate from the browser market. No issuer
listing, wallet authorization flow, live node deployment or public settlement.
The tokens have no backing, price or redemption. No real keys or funds.

Run from the repository root with the pinned Node version:

```sh
cd contracts
npm ci --ignore-scripts
node --test tests/market-otc.test.mjs
```

The suite compiles Solidity in memory and runs it on EthereumJS Shanghai with
chain ID 771811. It supplies simulated callers and a mock PQ registry at
0x101. It does not verify signatures, consensus, the compatibility of contract
creation with a network, or a deployed asset's identity.

## Terms and lifecycle

1. The maker creates one offer naming a different registered plain taker, two
   positive integer quantities (up to 10^12 base units each, six decimals) and
   a lifetime of 4–1,000 blocks. Each experiment creates a fresh disposable
   pair: LOT_A initially belongs to the maker, LOT_B to the taker. Both
   addresses are immutable. Matching symbols across offers convey **no**
   shared asset identity. No token address can be supplied at creation.
2. Each participant approves the offer address for its exact leg. Approval
   does not reserve balances. Either holder can revoke with zero. The maker
   can cancel before settlement. Transaction order, not broadcast time,
   determines the outcome of races.
3. The named taker calls fill with both addresses and quantities before
   expiresAt. The contract moves tokens directly between holders, checks
   exact balance changes and zero remaining allowances. Failure of either leg
   reverts the entire fill including its logs, **not** previous approvals or
   any outer transaction fee. A successfully filled offer cannot execute again.
4. Expiry is a height condition, not a background write. Treat Open as
   non-executable once height >= expiresAt. After failure, cancellation or
   expiry, explicitly revoke any remaining approvals. No cleanup daemon exists.

## Limits

Only the two restricted ERC-20 fixtures within an offer are used. No external
assets, arbitrary callbacks, native TLV, issuer TTUSD, proxies, website
custody, fees charged by this contract, oracles, partial fills, order matching,
lending or leverage. The TTUSD issuer requires a registered spender and caller;
this experiment neither relaxes that rule nor emulates a registered contract.

Per-offer token creation is deliberately unsuitable for an exchange. A shared
pair would require separate issuer-approved settlement authorization, token
and deployment identity verification including genesis and code, wallet-side
review of both legs and deadlines, network tests and independent review.
