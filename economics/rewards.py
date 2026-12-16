"""Reference transitions over inputs certified by a calling consensus implementation.

Eligibility commitments bind exact weights and interval, but a digest is NOT a
consensus certificate. This module neither authenticates a chain nor moves funds.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
import re

from .accounting import (BPS, P, POLICY_HASH, allocations, cap_atlv, check_time,
                         digest, integer, month, scheduled, seconds, split_fee)


def _id(key):
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9:_-]{1,128}", key):
        raise ValueError("invalid reference identifier")
    return key


def _weighted(value, weights):
    """Largest remainder, tie-break by ASCII identifier, no floating point."""
    total = sum(weights.values())
    integer(total, cap_atlv, 1)
    results = {k: value * v // total for k, v in weights.items()}
    rank = sorted(weights, key=lambda k: (-(value * weights[k] % total), k))
    for k in rank[:value - sum(results.values())]:
        results[k] += 1
    return results


@dataclass(frozen=True)
class Operator:
    name: str
    # Each stake entry must already be active, eligible and non-duplicated.
    stakes: tuple[tuple[str, int], ...]
    commission_bps: int = P["staking"]["default_commission_bps"]

    def __post_init__(self):
        _id(self.name)
        integer(self.commission_bps, P["staking"]["max_commission_bps"])
        if type(self.stakes) is not tuple or not self.stakes or any(type(x) is not tuple for x in self.stakes):
            raise ValueError("immutable stakes required")
        if len(dict(self.stakes)) != len(self.stakes) or self.stakes != tuple(sorted(self.stakes)):
            raise ValueError("duplicate or unordered delegation")
        for member, n in self.stakes:
            _id(member)
            integer(n, cap_atlv, 1)
        integer(self.power, cap_atlv, 1)

    @property
    def power(self):
        return sum(n for _, n in self.stakes)


def snapshot(start: datetime, end: datetime, validators: tuple[Operator, ...], chain: str, height: int):
    """Commit the exact pre-interval eligibility, weights and rate schedule."""
    if type(validators) is not tuple or len(validators) > P["staking"]["max_active"]:
        raise ValueError("invalid validator set")
    names = [v.name for v in validators]
    if names != sorted(set(names)):
        raise ValueError("duplicate or unordered validator")
    integer(sum(v.power for v in validators))
    return digest(["TALVA:eligibility:v1", POLICY_HASH, _id(chain), integer(height, 2**63 - 1, 1),
                   check_time(start).isoformat(), check_time(end).isoformat(),
                   [[v.name, v.commission_bps, v.stakes] for v in validators]])


def distribution(gross, operators):
    """Return disjoint (operator, payee, component) credits."""
    integer(gross)
    shares = _weighted(gross, {op.name: op.power for op in operators})
    postings = {}
    for op in operators:
        share = shares[op.name]
        cut = share * op.commission_bps // BPS
        postings[op.name, op.name, "commission"] = cut
        for k, n in _weighted(share - cut, dict(op.stakes)).items():
            postings[op.name, k, "stake"] = n
    if sum(postings.values()) != gross:
        raise ValueError("nonconserving reward split")
    return postings


@dataclass(frozen=True)
class Tranche:
    snapshot_id: str
    validators: tuple[Operator, ...]
    remaining: int


class Reserve:
    """One call per finalized block. Deterministic FIFO. Never use speculative state."""
    def __init__(self, origin, chain):
        self.origin = self.last = check_time(origin)
        self.chain = _id(chain)
        self.height = self.entitled = self.distributed = self.unearned = 0
        self.queue = deque()
        duration = seconds(month(origin, P["reserve"]["months"]) - origin)
        self.limit = allocations()["security"] * P["reserve"]["max_distribution_seconds_per_block"] // duration

    @property
    def pending(self):
        return self.entitled - self.distributed - self.unearned

    @property
    def restricted(self):
        return allocations()["security"] - self.distributed

    def finalize(self, end, validators, expected_commitment):
        """Only use a commitment authenticated by the caller's finalized state."""
        start = self.last
        actual = snapshot(start, end, validators, self.chain, self.height + 1)
        if actual != expected_commitment or end <= start:
            raise ValueError("time or eligibility commitment mismatch")
        target = scheduled(self.origin, end)
        increment = target - self.entitled
        if increment and (not validators or seconds(end - start) > P["reserve"]["max_earned_step_seconds"]):
            self.unearned += increment
        elif increment:
            self.queue.append(Tranche(actual, validators, increment))
        self.last = end
        self.height += 1
        self.entitled = target
        budget = self.limit
        postings = []
        while budget and self.queue:
            tranche = self.queue[0]
            paid = min(tranche.remaining, budget)
            credits = distribution(paid, tranche.validators)
            postings.append((tranche.snapshot_id, credits))
            self.queue.popleft()
            if tranche.remaining > paid:
                self.queue.appendleft(Tranche(tranche.snapshot_id, tranche.validators, tranche.remaining - paid))
            budget -= paid
            self.distributed += paid
        return postings


@dataclass
class FeeJournal:
    """Single transaction fee disposition, not a second native/EVM asset ledger."""
    ids: set = field(default_factory=set, init=False)
    totals: dict = field(default_factory=lambda: dict.fromkeys(P["fee_bps"], 0), init=False)
    collected: int = field(default=0, init=False)

    @property
    def extant(self):
        return cap_atlv - self.totals["burn"]

    def post(self, txid, *, base, priority=0, refund=0, payer, status):
        _id(txid)
        _id(payer)
        if txid in self.ids:
            raise ValueError("duplicate fee event")
        if status not in ("success", "revert"):
            raise ValueError("only executed transactions can incur a fee")
        charged = integer(integer(base) + integer(priority), self.extant)
        fee = charged - integer(refund, charged)
        parts = split_fee(fee)
        for k, v in parts.items():
            self.totals[k] += v
        self.collected += fee
        self.ids.add(txid)
        return {"txid": txid, "payer": payer, "status": status, "net": fee, **parts}


def supply(*, burned, restricted, bonded, unbonding, excluded_liquid):
    """Report mutually exclusive buckets first, then overlapping derived views."""
    for n in (burned, restricted, bonded, unbonding, excluded_liquid):
        integer(n)
    extant = cap_atlv - burned
    spendable = integer(extant - restricted - bonded - unbonding)
    circulating = integer(spendable - excluded_liquid)
    return {"genesis": cap_atlv, "total_extant": extant, "burned": burned,
            "locked_or_restricted": restricted, "unlocked": extant - restricted,
            "bonded": bonded, "unbonding": unbonding, "spendable": spendable,
            "circulating_estimate": circulating}
