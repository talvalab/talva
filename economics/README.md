# TLV economics laboratory

**Proposed rules, not a live ledger.** This independent Python reference is suitable for
replaying integer vectors and reviewing economic assumptions. It does not issue assets,
observe balances, sign transactions, estimate a market price or certify node behavior.

## Reproduce from the repository root

Python 3.12, standard library only. No network, credentials or random seed needed.

    python3 -B -m economics.generate --check
    python3 -B -m unittest discover -s economics -p 'test_*.py' -v
    python3 -B -m economics.simulator --input economics/scenarios/stress.json --out .local/economics

Compare the output with [checked-in evidence](evidence/report.md). To explore a case,
copy the input outside the tree, edit a scenario and pass its path to --input. Use a
fresh output directory. assumptions.json records model inputs, scenarios.csv supplies
the expanded results, and report.md is the short comparison. To intentionally regenerate
the committed artifacts, run economics.generate without --check and rerun the simulator
with --out economics/evidence. Review the diff; regenerated values are not approvals.

## Accounting decisions

* [tlv.json](policy/tlv.json) is the policy source. [POLICY.md](policy/POLICY.md) and
  [public.json](policy/public.json) render its English disclosure. The
  digest identifies canonical JSON contents, not the bytes of a pretty-printed file.
  A matching digest alone authenticates neither a signer nor a block.
* One TLV is 10^18 atlv. Supply and payout calculations use integers; 10,000
  basis points (bps) is 100%. Use decimal strings, not binary floats. The five
  allocation buckets exhaust the one-billion-TLV cap. Security rewards move
  existing restricted units; burns reduce extant supply, never restore mint capacity.
* Founder and company grants are non-revocable. Nothing vests before the 12th UTC
  month anniversary; 12/48 vests then, reaching 48/48 at month 48. Short months
  clamp the original day, without permanently shifting future anniversaries.
  A vesting calculation is not a disbursement. A ledger must track amounts already
  claimed and prohibit transfer, wrapping, delegation and voting of locked principal.
* One executed transaction, one fee event, including reverts. Submit a batch once,
  not per child call. Name the actual sponsor as payer if applicable. Net retained fee
  is base plus priority less refund; never include transferred principal. Each 10%
  share rounds down; the reward pool receives the rest including dust. Zero net
  yields zero income. The journal rejects duplicate IDs in memory, not across
  restarts. A node must debit and post atomically with persistent replay protection.
* The security schedule is linear by elapsed UTC second over 144 calendar months.
  Differences of cumulative floors avoid drift. An interval over 30 seconds or with
  no eligible set leaves the entire new increment indefinitely restricted. Otherwise
  an immutable eligibility snapshot owns the tranche. The per-block payout budget
  is the floor of ten seconds of scheduled release. FIFO backlog may drain after
  month 144; it never changes hands when validators rotate. Unpaid, unearned and
  not-yet-scheduled funds remain restricted. Largest-remainder allocations use
  deterministic identifier ordering for ties. The caller must supply authenticated
  finalized snapshots, not merely recompute a digest from untrusted data.
* For supply reconciliation, add restricted, bonded, unbonding and spendable once
  each to obtain extant supply. Unlocked overlaps the last three. Circulating is
  an estimate after excluding a declared subset of spendable balances. Neither
  view should be added to the primary buckets.

## Reading the stress cases

These are constant-input, 365-day sensitivities beginning on the specified month
anniversary, not block replays. Per-transaction fee rounding precedes aggregation;
uptime approximates eligible reserve release rather than modeling FIFO delays.
The operator model groups founder and company stake with affiliated validators.
Third-party delegation affects voting concentration without becoming company
property. The strict below-20% target is a diagnostic, not an enforced cap or proof
of independent operators. Concentration can threaten liveness even if a modeled
business result is positive.

Gross fee marks are not earnings. Compare operating costs, sponsorship, rewards
and commissions in the CSV. USD conversion and sale assumptions are hypothetical;
sale proceeds after liquidity limits, slippage and fees are **not** incremental
income on top of marked holdings. Neither actual founder distributions nor
cash proceeds are known. This is not a financial recommendation.

## Release boundary

The [development component](policy/genesis.dev.json) contains synthetic role labels,
not usable addresses. Production generation deliberately fails. The proposal separates
community and ecosystem custody (each 5 of 9 with seven days' delay) from company
custody (3 of 5). No signer set has been established. Before release, independently
verify recipient ownership, post-quantum threshold authorization, signer independence,
public notice and governance approval of any destination change, including the
seven-day delay. Require chain-specific genesis validation, finalized-state replay
against these vectors, durable bounded backlog handling, lock and commission
enforcement, and independent review. A simulator test passing does not clear these
gates.
