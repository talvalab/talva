# Reading the owner console's network metrics

Use these two projections only behind the console's authenticated routes. The inputs are the configured local application and CometBFT endpoints. A successful observation does not establish independent consensus verification, execution proof, circulating supply, earnings, ownership or authority over funds.

## Block window

The overview uses at most 32 consecutive blocks through the observed application height. It requires both genesis pins, an observed fleet primary, a recent matching block hash and time, and consistent roots at any shared application height. The two metadata pages include one additional preceding block when available and the sampled fleet tip if it is slightly ahead. Header links, reported heights, counts and monotonic timestamps must agree. The first block after an observed application height must refer to its state root when that header is in the sample.

Transactions per second divide the count in blocks with a known preceding interval by the duration of those intervals. Average block time uses the same intervals. A window beginning at genesis omits the first block from the rate calculation. The total count includes every displayed block. An unavailable rate is `null`.

Only successful direct native transfers contribute to gross transfer volume. It can include repeated movement of the same funds. Contract value, token logs and internal transfers are outside this metric. Fees include reverted transactions. Values use decimal integer strings in atlv. When transaction counts are nonzero, the receipt index must match the per-height transaction counts and cumulative fee and burn figures. Missing or inconsistent coverage leaves value and status totals `null`.

Supply and restricted pools refer to the observed application height. Bond totals and registered voting power use only a stable validator snapshot. Registered power gives no evidence of actual votes. Reserve amounts require a matching end snapshot. Pending reserve is the scheduled amount less distributed and unearned amounts. The console checks the reserve against the proposed 50% allocation. It never attributes a validator, reward or pool to the operator.

## Explicit receipt view

Only the separate receipt view returns public sender, destination and transaction IDs. It shows up to 100 recent direct transfers and reverted EVM transactions over the latest 32 heights. It sorts descending by height and then ascending by ID because the receipt index omits within-block order. A reverted amount is an attempt. The fee can still be charged. Any client-side filter applies to the returned rows only.

The service reads the local receipt index between two snapshots of the same height and state root under the trusted application pin. It also checks the checkpoint, per-transaction fee split, aggregate charges, corresponding fee pools, burn and supply. A changed snapshot, malformed record or inconsistent fee coverage withholds the view. The 512 KiB response limit applies to the entire index, including older entries. A large index can leave value metrics unavailable while block counts remain available. A local fee match alone cannot prove completeness.

## Verification

From the repository root with the pinned Node.js toolchain run `node --test services/control-plane/analytics.test.mjs services/control-plane/receipts.test.mjs`. These tests use ephemeral loopback services with synthetic responses.
