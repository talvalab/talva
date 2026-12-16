# 10 — TALVA Market simulator

**Private loopback prototype. No deposits, withdrawals, real orders or settlement.**
The site lets one person rehearse wallet approval, inspect depth and test order
accounting against a finite fixture. The numbers are not quotes, valuations,
other users' orders or evidence of liquidity. TTUSD is not USDT and cannot be
redeemed. Nothing here constitutes a listing or approval to launch an exchange.

Use only the disposable paper wallet. Signing in does not authorize trading.
Each order and cancellation requires its own signature.

## Rehearse a session

From the repository root with Node.js 24.24.x and GNU Make, run each command
in **a different terminal**, leaving both in the foreground:

```sh
# Terminal 1: private site
make site-dev
```

```sh
# Terminal 2: one disposable ML-DSA-65 identity
node services/market/paper-wallet.mjs http://127.0.0.1:4173
```

1. Open [Market](http://127.0.0.1:4173/market/) on the same computer. Do not
   expose the server through a tunnel, proxy or public interface. Use the same
   origin in both places; the terminal takes the origin **without** a path.
2. Request login. Copy the whole `TPM1.` challenge into the second terminal.
   Check the displayed origin, action, account, pair, terms and expiry there.
   Press Enter to reject any discrepancy. Type `APPROVE` only for the expected
   paper action. Paste the single `TPP1.` proof back into the requesting page.
3. Keep that signer open. Repeat the review for **each** order and cancellation.
   Login itself grants no permission to trade. The prototype uses single-use,
   session-bound challenges with a two-minute lifetime. On a timeout, refresh
   the snapshot before requesting another challenge: a lost response is not
   proof the server rejected the action.
4. Log out, type `exit` in the signer, then stop the site. Closing the signer
   alone does not log the browser out. Logout, session expiry (20 minutes) or
   server restart discards access to the simulated book. There is no recovery.

The [signer](../../services/market/paper-wallet.mjs) creates a new key in
memory. Never paste a seed, vault password, private key or transaction into
this flow. Desktop and Chrome wallet transaction signing are deliberately
not connected. The browser does not need wallet files or a node endpoint.

## First-stage acceptance checks

Use a fresh session and perform the following checks in order. These are
reproducible fixture expectations, **not** examples of market pricing.

| Action | Expected paper result |
| --- | --- |
| Before login, then after login | Public sample depth but no account balance; then 1,000.00 TLV and 1,000.0000 TTUSD available. The fixture starts with 12 levels per side. |
| Submit a buy limit for 2.00 at 0.50 | No fill. 1.0000 TTUSD locked, 999.0000 available. The remaining order is open. |
| Sign cancellation for that exact order ID | The reservation is released. Both balances match their starting values. No fill is reversed. |
| Submit a buy IOC for 30.00 with a 1.01 ceiling | Only 25.00 fill at 1.01, costing 25.2500. The remaining 5.00 expire, not rest. Expected status: `partial_expired`; balances: 1,025.00 TLV and 974.7500 TTUSD, no locks. Best ask moves to 1.02. |
| Replay an accepted cancellation proof, or try another session's approval | Reject without changing balances or creating another fill. |
| Start an independent session | Original fixture again, not the previous user's book or a continuation of its history. |

The [engine](../../services/market/engine.mjs) uses integer lots (0.01 TLV),
price ticks (0.01 TTUSD per TLV) and quote units (0.0001 TTUSD). Inputs are
decimal strings. A buy ceiling or sell floor is mandatory even for
immediate-or-cancel (IOC). The fixture charges zero fees. An incoming order
can consume eligible levels in price/time order. Unfilled limit quantities
reserve quote at the limit for buys or base quantity for sells. **No external
maker arrives later**: a resting order can be cancelled, but cannot earn a
future fill from another user or from an automatic refill. Self-crosses are
rejected. The prototype caps open orders at 32 and retains only 64 recent fills.

The local [HTTP adapter](../../services/market/http.mjs) exposes
`GET /api/market/snapshot` and same-origin JSON POSTs under `/api/market/`:
`challenge` takes `{action, terms}`, `confirm` takes `{challenge, proof}`, and
`logout` takes `{}`. Login terms are empty; orders specify `side`, `type`,
`price`, `quantity`; cancellation specifies `id`. Keep the session cookie
private. This is a browser prototype, not a broker API or a bot credential.

```sh
node --test services/market/*.test.mjs
```

See [verification](../verification.md) for recorded runs and limitations.
A passing simulation test does not verify a deployed contract or a public
service. The [separate ERC-20 OTC experiment](../../contracts/market/) is an
isolated EthereumJS harness, not the site's matching or settlement backend.

## Capability matrix

**P0** describes the paper prototype only. **P1–P3** are proposed experiments,
not enabled features or dates. **Restricted** means outside the spot roadmap;
passing a spot gate never enables credit or derivatives.

| Area | P0 boundary | Proposed next step and acceptance condition |
| --- | --- | --- |
| Spot execution | One simulated TLV/TTUSD pair; buy/sell limit, bounded IOC, partial fill, reserve, cancel | **P1:** post-only must never take; fill-or-kill must fill completely or change nothing; good-till-time must stop at the specified boundary. Atomic cancel/replace must define queue priority. No unbounded market orders. |
| Charting and history | Snapshot depth and recent session fills, no continuous price feed | **P1:** sequenced tape, spread, time buckets, OHLCV candles, VWAP and export from actual recorded events. Distinguish empty intervals from missing data. Show stale status on gaps; never invent candles or volume. |
| Conditional orders | No trigger service | **P1:** stop-limit, take-profit, trailing stop, OCO and bracket controllers. Bind source, direction, threshold, expiry, child limits and total size. Persist trigger state; atomic sibling cancellation and partial-fill resizing must prevent double spending. Triggering is not execution. |
| Scheduled execution | No background order authority | **P1:** TWAP, participation/VWAP and iceberg simulations. Bound the parent budget, slices, price and lifetime; pause on stale inputs. Restart must not submit a slice twice. |
| Market makers and API | Fixed finite counterparty; local browser API only | **P2:** versioned snapshots and deltas, authenticated scoped order entry, idempotent client IDs, rate limits, self-trade prevention across linked accounts, exposure caps, mass cancel and disconnect timeout. Test replay, reconnect and cancel/fill races under load. |
| Listings and wallets | Disposable paper identities, no asset verification by symbol | **P2:** bind genesis, asset ID, runtime identity, decimals and issuer controls. Display mint, freeze and upgrade powers. Quarantine unknown assets and re-review changes. Limit spam without treating a paid listing as trust. |
| Liquidity provision (LP) | No pools, shares, inventory deposits or yield | **P3:** separate AMM sandbox with explicit reserve invariant, share mint/burn rounding, fee attribution, slippage bounds and withdrawal accounting. Test empty or imbalanced pools and loss scenarios. Treasury policy is not customer liquidity. |
| Auctions and routing | No batch clearing, routing or solver network | **P3:** compare opening/reopening auctions, request-for-quote and batch intents. Specify cutoff, tie-break, partial allocation, quote expiry and failure recovery. Recheck every signed limit and fee at settlement. No best-price guarantee. |

### Release gates, in order

1. **P1: repeatable paper events.** Build a deterministic event journal and
   replay it across restarts. Compare all balances, reservations and receipts.
   Simulate duplicate, reordered and missing events. Controllers may issue
   only previously authorized, bounded children; otherwise ask for a new
   signature. Stop on stale data or ambiguous account state.
2. **P2: isolated multi-party devnet.** Keep indicative depth, matched
   quantities and finalized transfers distinct. Require scoped PQ approvals
   independent of login, with network/genesis, settlement target, exact asset
   pair, side, quantity, price bound, maximum fee, nonce and expiry. Require
   atomic delivery versus payment or no transfer. Reconcile against verified
   finality, deduplicating by network, genesis, settlement target, transaction
   and fill index. Test competing fills, partitions, restart, stale signatures
   and withdrawal of authority. Measure confirmation latency separately from
   order acceptance; publish test workload, hardware and failure rates.
3. **P3: compare mechanisms, still private.** Replay identical workloads
   through each proposed venue. Account for fees, price impact, settlement
   failures, unfair ordering and liveness during outages. Keep user assets,
   company treasury, owner observation and validator powers separate.
4. **No automatic launch.** Require independent security and economic review,
   legal assessment for each jurisdiction and product, abuse monitoring,
   reconciliation, incident response and recovery drills, then explicit
   owner authorization. A local pass or an owner dashboard is not clearance.

### Separate restricted workstreams

| Product | Additional prerequisites before any release consideration |
| --- | --- |
| Margin, borrowing and short sales | Independent credit and custody design, collateral haircuts, isolated versus cross-account loss limits, interest and default accounting. No borrowing against paper balances. |
| Perpetuals | Independent index and mark methodology, stale-oracle halts, funding, liquidation controls, insurance and a disclosed loss waterfall under extreme gaps. |
| Dated futures | Contract size, maturity calendar, deterministic expiry price, disrupted-market fallback, delivery versus cash settlement and default management. |
| Options | Exercise style, assignment and expiry rules, collateral for writers, portfolio stress and independent valuation under illiquidity. |

None of these products is implemented by adding a ticket type. Each requires
its own independent risk, security and legal review. None inherits the
simulator's zero-fee assumption, balances or signing authority.

## Design references, not integrations

- [dYdX: Limit Order Book and Matching](https://docs.dydx.exchange/concepts-limit-order-book-and-matching)
  describes short-term orders in node memory before matching. The design
  lesson for TALVA is to distinguish a local view from finalized settlement.
- [CoW Protocol: Solvers](https://docs.cow.fi/cow-protocol/concepts/introduction/solvers)
  describes batch competition over signed intents and settlement checks on
  order limits. The proposed comparison would test those constraints, not
  rely on a solver's promise or adopt an existing approval model.

For future, separate retail checkout and card-rail options, see [merchant rails](../architecture/merchant-rails.md). The paper market is not a payment funding source.
