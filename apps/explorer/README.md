# TalvaScan

Served by the [site gateway](../site/README.md) at /explorer/. No independent process or static server is needed.

- Block list: six per page, details include up to 100 transaction IDs, header app hash and reported commit signature count. A missing commit is not treated as finality.
- Transaction IDs: 64 hex digits, optional 0x. App receipts preferred, otherwise Comet transaction metadata. For a 64-digit hex account ID choose Account explicitly; automatic detection defaults to transaction. Use the canonical account ID, not a handle.
- Choose Contract for a 0x-prefixed 20-byte address. Runtime byte length, SHA-256 and native balance are node observations, not verified source or issuer identity.
- Validators: ten per page; voting power is not a reward rate. Account balance, delegations, accrued rewards and pending withdrawals are separate values. Amounts convert from integer atlv with 18 decimals, never floating-point currency.
- Economics: cumulative fee shares, burn and current reserves are presented separately from the proposed genesis policy. No operator commission or individual payout is inferred from aggregate reward fees.

The UI reads the local node directly via a restricted gateway, not the separate durable indexer. No token ledger, independently verified contracts, vesting/release event history, treasury expenditure history, governance activation calendar, upgrade readiness or automated fork reconciliation is asserted.

## Interface checks

Run `python3 apps/explorer/browser_test.py` from the repository root with Python Playwright and Chromium installed. Set `CHROMIUM_PATH` to use an existing Chromium executable. The script starts a local gateway on a disposable port and supplies simulated API responses in the browser. It checks five viewport sizes, both themes, tabs, pagination, account/transaction disambiguation, exact TLV display, contract lookup, missing signatures, synchronization, mismatched identity and disconnection. This is a UI check only. It does not start validators or verify any ledger state.

The masthead is an illustration. The telemetry cards show a snapshot, not a live stream. Use **Refresh** to fetch another observation. Narrow screens keep each block's labels next to its values; open a height to see the complete block hash.
