# Optional timed TLV vault — disabled by default

One immutable contract per grant. No genesis allocation, automatically activated feature, autonomous executor, proxy, recovery owner, administrator or company override. The default demos never deploy one. Explicit loopback exercise: with the local network running, from contracts/ run `npm run demo:vault`. It creates a disposable owner and beneficiary, locks one test TLV, checks early refusal and cancellation/refund, then rejects repeat cancellation. Run `npm test` for isolated EVM checks with controlled timestamps.

The owner signs a devnet CREATE with `TimedVault(recipient, amount, secondsDelay, kind)` and native value **exactly** amount in atlv. Pin chain 771811, genesis and bytecode. Verify both distinct full registered PQ identities and derived handles. Review the destination, amount, mode, delay, fee and revocability before signing. No token deposits or arbitrary extra payments. Only principal is released; never force extra value into the contract.

- Mode 0: transfer claimable after the creation block timestamp plus delay.
- Mode 1: inactivity means no successful explicit owner `checkIn()` on this vault before the cutoff. A check-in resets eligibility to that block timestamp plus the fixed delay. Ordinary wallet activity, application logins and status checks do not count. No late renewal.
- Delay range is 3,600 through 315,360,000 seconds per interval. Time is consensus block time, not a device clock, civil calendar, or guaranteed delivery time.
- The named beneficiary must sign `claim()` at or after eligibility. **No automatic dispatch**. The owner may `cancel()` for a full principal refund until a successful claim, including after eligibility. Both must be registered at execution and have separate gas funds. If simultaneous, ledger order decides. Only one terminal transition succeeds; failed payments revert. Monitor Opened, Extended and Released and confirm finality.

Revocable devnet prototype, not an irrevocable gift, proof of death, estate instrument or legal inheritance service. Lost keys, missed check-ins, consensus outages and changing timestamps can affect availability. No automatic wallet integration or production review.
