# TALVA | A window to stop a payment

Research note · 2026-12-12 · **Design proposals, not activated network features.**
No first-of-its-kind claim. A standard, a draft, a shipped protocol and a verified
implementation in TALVA are different things.

**Start with one user story.** A phone requests a large withdrawal. An independent
device can see its exact destination, verify its deadline without trusting a push
service, and return it to a precommitted cold account. The device can never choose
a new recipient. Show “pending until finalized height H” rather than “sent” or a
promise of a particular number of hours. This is not a reversal of settled funds.

## What exists already

| Primary material | Observed status | What that does **not** establish |
|---|---|---|
| Bitcoin [BIP 68](https://bips.dev/68/) and [112](https://bips.dev/112/) | Deployed relative locks and script checks | A delay by itself does not bind subsequent payout destinations. |
| [BIP 345](https://bips.dev/345/) and [443](https://bips.dev/443/) | Specialized vault proposal closed; proposed replacement, output commitment verification, Draft | Neither text establishes an active general Bitcoin vault opcode. Borrow the constraints, not the script format. |
| [BIP 157](https://bips.dev/157/) and [158](https://bips.dev/158/) | Deployed compact filter protocol and encoding | Filter matches may be false positives. Bitcoin's protocol is not a TALVA finality proof or notification SLA. |
| Ethereum [Pectra activation](https://ethereum.org/en/roadmap/pectra/) and [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) | Mainnet upgrade on 7 May 2025; delegation EIP Final | Delegated account code does not retire the original authorization key. |
| [EIP-8051](https://eips.ethereum.org/EIPS/eip-8051) | Draft ML-DSA precompile | Even a verifier would not migrate account, validator or governance keys by itself. |
| Bitcoin [BIP 360](https://bips.dev/360/) and [361](https://bips.dev/361/) | Draft commitments and migration proposals | Reducing long-lived key exposure is not protection during spend. No sunset schedule is assumed here. |
| NIST [FIPS 204](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf) and [205](https://csrc.nist.gov/pubs/fips/205/final) | Published ML-DSA and SLH-DSA standards | A standard does not certify our library, device, composition or chain. |

Recheck proposal headers at implementation review. None of the following depends
on another chain activating a draft.

## 1. Sealed withdrawal · first local prototype

Use a dedicated native escrow, not a wallet timer. Initially support only native
TLV, one open request per vault and no arbitrary contract calls. Sign canonical,
length-delimited data: domain, chain and genesis, vault ID, policy version,
monotonic nonce, asset, integer amount, exact payout and recovery addresses,
delay, request expiry and fee ceiling. Resolve aliases **before** approval.
The signed policy sets a minimum delay and immutable cold route.

1. On inclusion at height h, require the hot authority, debit available principal
   once, and store the complete intent with unlock H = h + delay. Reject overflow.
2. For heights strictly below H, a separate recovery quorum may move the entire
   escrow to the fixed cold address. It cannot set another address or change fees.
3. Starting at H, anyone may pay the execution fee to settle the exact signed
   payout. No automatic job is required; expose a permissionless retry action.
   Fees are separate from principal on both paths.
4. Terminal states consume the nonce forever. Reopening requires a new signed
   intent. No policy edits, allowances, EVM route, owner override, delegation or
   upgrade hook may drain the escrow or shorten an open delay.

**Invariant:** available + pending + paid + recovered stays constant excluding
separately funded fees. At most one terminal posting. Request expiry limits
admission, not settlement. A signed cancellation in a mempool is not protection:
it must be included before H. Delays in blocks do not guarantee wall-clock time;
measure inclusion under congestion and validator outages before setting a minimum.

### Local boundary experiment

Run the following from the repository root with Python 3. It checks all 625
four-step traces in a toy model at heights H−2, H−1, H, H+1. It does **not**
exercise the node, proofs, signatures, fee handling or real persistence. Keep
the model as an oracle when building integration tests.

~~~python
from itertools import product

seen = set()
for trace in product(("cancel", "pay", "redirect", "replay", "idle"), repeat=4):
    pending, recovered, paid = 17, 0, 0
    for delta, action in enumerate(trace, -2):
        if action == "cancel" and delta < 0:
            recovered += pending
            pending = 0
        elif action == "pay" and delta >= 0:
            paid += pending
            pending = 0
        assert pending + recovered + paid == 17
        assert not (recovered and paid)
        assert delta >= 0 or paid == 0
    seen.add((pending, recovered, paid))
    expected = ((0, 17, 0) if "cancel" in trace[:2] else
                (0, 0, 17) if "pay" in trace[2:] else (17, 0, 0))
    assert (pending, recovered, paid) == expected
assert len(seen) == 3
print("625 traces; pending, recovered and paid all reachable")
~~~

Next: submit both terminal calls in both orders within the same local block,
restart between admission and settlement, then compare state roots and postings
on independent nodes. Alter every committed field separately and require rejection.

## 2. Proof-checked watch mode · companion prototype

An offline signer should not need to share a seed with an alert service. A
read-only companion downloads all block summaries at fixed cadence, scans locally
for vault events and retrieves candidate receipts. Start with full bounded event
lists; add deterministic compact filters only after measuring bandwidth. For
omission resistance the summary root must be consensus-committed, with every
validator recomputing it from the complete ordered event set. An indexer's
signature alone is insufficient.

Verify header finality from a trusted checkpoint through validator changes, then
check event inclusion and current pending state against the finalized roots.
Deduplicate by chain, height and event index. Persist a cursor only after durable
processing. Missing heights, stale head, unsupported proof version or disagreement
must show **coverage unknown**, never “all clear”. Relays never authorize spending.
Public IDs remain linkable; fetching individual proofs may disclose interests.
Offer local full-node scanning. No guarantee against censorship or offline devices.

**Local experiment:** replay 10,000 synthetic summaries via three independent
local processes. Compare against a full scan, injecting gaps, reordered responses,
duplicates, bad roots, stale checkpoints and false positives. Require zero missed
events on fully verified ranges, no duplicate user alerts, unknown coverage for
unresolved gaps and complete catch-up after restart. Record bytes, memory and
finality-to-alert p50/p95/p99, including the slowest device. Not yet measured.

## 3. Continuity vault · experimental, opt-in only

Inactivity is **not proof of death**. Avoid automatic forfeiture. Put only an
explicitly selected amount into a separate account. Commit the beneficiary,
independent guardian set and threshold, inactivity interval I, challenge interval
C and policy version. Only a dedicated owner-signed heartbeat resets I; incoming
dust, passive staking, sponsor activity and ordinary app use do not.

After I finalized blocks without a heartbeat, the beneficiary plus a guardian
quorum may open one claim. A heartbeat before claim height + C voids the claim
and advances its nonce. At or after that boundary only the committed beneficiary
can receive the reserved amount. No alternate redirect, simultaneous withdrawal
or owner heartbeat after expiry. Freeze policy changes during claims. A lost
beneficiary key or unavailable quorum may strand funds. Require explicit consent,
an independent recovery drill and jurisdiction-specific review before any use.

**Local experiment:** vary both boundaries by ±1 block; test duplicate guardians,
heartbeat and opening in both orders, repeated claims, beneficiary key loss and
a chain halt. Require identical ownership for both same-height orderings, no
elapsed blocks during halt and no transfers without a challenge interval.
Do not enable this feature merely because a simulator passes.

## 4. Two-authority key migration · research only

Separate account identity from the active verifier. Install only reviewed,
versioned algorithms in a coordinated release. Start with FIPS 204 ML-DSA-65.
A migration intent binds old and new policy hashes, chain, account, version,
nonce, activation height and expiry. Require existing-policy authorization and
proof of control under the new policy over identical bytes. Until activation
allow cancellation by the original policy; at activation atomically invalidate
old versions and outstanding approvals, including session keys and EVM routes.
Open vaults must settle or recover before migration; never silently rewrite them.

A second family such as FIPS 205 is a lab candidate, not a fallback accepted
with OR. For a pre-enrolled dual policy require both independent authorizations;
bound key count, lengths and verification cost before parsing. No custom signature
aggregation. A compromised sole authority cannot be made trustworthy by adding
an attacker-selected second key; a lost sole key cannot be recovered by this
path. Any independent recovery authority must be enrolled beforehand.

**Local experiment:** use published test vectors plus two independently maintained
implementations. Reject wrong domains, unknown suites, repeated signers, stale
versions and partial authorization. Replay pending transactions across activation
and restart. Measure signer latency, encoded bytes, verification CPU and block
capacity before selecting limits. Account migration does not migrate validator,
transport, governance or software-release keys; test those paths separately.

## Decision

Build the escrow and watch mode together on a disposable local chain. Without
verified coverage and a feasible cancellation window, the delay only creates
friction. Keep succession and new signature compositions off by default pending
independent review. Do not market these designs as deployed or uniquely secure.
