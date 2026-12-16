# Talva Earn · native delegation and claim

This opt-in rehearsal uses four validators in an isolated [development network](../operations/devnet.md). The script creates one disposable ML-DSA-65 identity, consumes a single 100 TLV test grant and delegates 1.25 test TLV. It never imports an existing wallet or writes a private key. Keep this devnet quiet for the entire run so transaction fee counters can be reconciled exactly.

## Run the rehearsal

Start a fresh local devnet, wait until all four nodes have advanced and keep the supervisor open. Run from the checkout root with Node.js 24.24.0. Pin the digest from the trusted local initializer, independently of the RPC APIs.

```bash
read -r -p 'Trusted local genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
export TALVA_RPC=http://127.0.0.1:18545
node scripts/earn.mjs --disposable
```

For a devnet using a test port offset, set the first application port to 18545 plus that offset. The other application ports add 10, 20 and 30. The four CometBFT HTTP origins use the corresponding offsets from 26657. Only numeric IPv4 loopback is accepted.

The command prints one JSON document to standard output on success. It exits nonzero on a failed check. Inspect the emitted transaction IDs if a run is interrupted. Never treat a lost response as a reason to issue another payment.

## What the script checks

1. Register a fresh account. Check the grant less the registration fee, zero pending principal and zero initial rewards.
2. Delegate to the first validator in this disposable genesis. Verify the change in bond, integer application voting power, sender nonce and available balance. Delegation weights apply to eligible votes from the preceding state. Wait at least three more heights and require positive observed rewards.
3. Undelegate the full principal. Check that all validators report the original validator bonds and powers, zero delegated principal and the exact pending amount. Read the containing block from all four CometBFT APIs. Verify the transaction is present and that release is exactly 1,814,400 seconds after the block timestamp rounded down to Unix seconds.
4. Attempt an early withdrawal. Require HTTP 400, unchanged account state and no receipt. Claim the accumulated reward and check its exact credit less the claim fee, zero remaining claimable balance and unchanged pending principal.
5. Compare each successful receipt and all final account values across the four application APIs. For each native transaction the charge in atlv is 21,000 plus four times the envelope length in bytes. Compare the complete fee-counter deltas with the per-transaction integer allocations to company, ecosystem, burn and rewards. The network-wide fee reward counter differs from the individual delegator's accrued reward, which can also include time-based reserve distributions.

## Observed run · 2026-12-16

On WSL Ubuntu, Go 1.27.5 and Node.js 24.24.0, four cohosted nodes at offset 300 agreed on the following results. The disposable initializer digest was `a9f59a6f5bce86b71ef9275482b0f80ecc1e0ac4d6368fba715eed71f04026bb`.

| Operation | Height | Charge in atlv | Observed result |
| --- | ---: | ---: | --- |
| Register | 3 | 64,272 | One fresh development grant |
| Delegate | 4 | 64,600 | 1.25 TLV staked, application power rose from 1,000 to 1,001 |
| Undelegate | 8 | 64,608 | Power returned to 1,000 and 1.25 TLV entered the waiting period |
| Withdraw early | — | 0 | Rejected with HTTP 400, no receipt or nonce change |
| Claim | 9 | 64,260 | 0.00164990564480002 TLV gross reward, zero remaining claimable |

Claim ID `1cfc81fb72c3dfd27cc5c8190510d85331fb961160e858dab1fd2ada7da3da58`. The successful transactions cost 257,740 atlv in total. Company, ecosystem and burn each accounted for 25,773 atlv and rewards for 180,421 atlv. The 1.25 TLV principal remained pending. The block time was 1,797,432,078 and the release time was 1,799,246,478 Unix seconds.

The real 21-day waiting period was preserved. The command does not wait 21 days, shorten the lock or withdraw the principal. The disposable key is discarded at exit. The separate Go fixture `go test -count=1 -run '^TestGovernedStake$' -v ./cmd/talvad` from the chain directory passed its early and mature withdrawal checks with controlled test time. No live maturity was observed.

These observations cover one cohosted test network with trusted API reads. Timing, participation and eligibility affect the amounts. Test TLV has no cash value. These figures establish no market return, recurring payout rate, independently verified finality or production availability.
