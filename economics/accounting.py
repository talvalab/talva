"""Deterministic integer reference rules for TLV. No node, signing or voting authority."""
from __future__ import annotations
import calendar
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BPS = 10_000
DAY = 86_400


def unique(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError(f"duplicate JSON key: {k}")
        result[k] = v
    return result


def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode()


def digest(obj):
    return hashlib.sha256(canonical(obj)).hexdigest()


P = json.loads((ROOT / "policy/tlv.json").read_text(encoding="utf-8"), object_pairs_hook=unique)
UNIT = 10 ** P["decimals"]
cap_atlv = int(P["genesis_tlv"]) * UNIT
POLICY_HASH = digest(P)


def integer(n, high=cap_atlv, low=0):
    if type(n) is not int or not low <= n <= high:
        raise ValueError(f"expected integer in [{low},{high}]")
    return n


def amount(s: str, places=P["decimals"]):
    """Unsigned, non-exponential, ASCII fixed-point amount; never round input."""
    if (type(s) is not str or len(s) > 62 or
            not re.fullmatch(r"(0|[1-9][0-9]*)(?:\.[0-9]{1," + str(places) + r"})?", s)):
        raise ValueError("invalid exact amount")
    whole, _, part = s.partition(".")
    return int(whole + part.ljust(places, "0"))


def display(n, places=P["decimals"]):
    whole, frac = divmod(abs(n), 10 ** places)
    return ("-" if n < 0 else "") + f"{whole}.{frac:0{places}d}".rstrip("0").rstrip(".")


def allocations():
    return {k: cap_atlv * v // BPS for k, v in P["allocations_bps"].items()}


def check_policy():
    if digest(P) != POLICY_HASH:
        raise ValueError("policy changed during execution")
    for key in ("allocations_bps", "fee_bps"):
        if sum(integer(x, BPS) for x in P[key].values()) != BPS:
            raise ValueError(f"{key}: shares must sum to 100%")
    if sum(allocations().values()) != cap_atlv or P["fee_bps"]["company"] > P["company_fee_cap_bps"]:
        raise ValueError("allocation rounding or company cap violation")
    if not 0 < P["vesting"]["cliff_months"] <= P["vesting"]["months"]:
        raise ValueError("invalid cliff")
    for name in ("company", "ecosystem", "community"):
        rule = P["custody"][name]
        integer(rule["required"], rule["signers"], 1)
    return POLICY_HASH


def split_fee(net_fee_atlv):
    net = integer(net_fee_atlv)
    result = {k: net * P["fee_bps"][k] // BPS for k in ("company", "ecosystem", "burn")}
    return {**result, "rewards": net - sum(result.values())}


def utc(timestamp):
    if not isinstance(timestamp, str) or not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", timestamp):
        raise ValueError("expected whole UTC seconds YYYY-MM-DDTHH:MM:SSZ")
    return datetime.fromisoformat(timestamp)


def check_time(t):
    if not isinstance(t, datetime) or t.tzinfo != timezone.utc or t.microsecond:
        raise ValueError("whole UTC seconds required")
    return t


def month(origin, count):
    check_time(origin)
    y, m = divmod(origin.month - 1 + integer(count, 1200), 12)
    year = origin.year + y
    return origin.replace(year=year, month=m + 1, day=min(
        origin.day, calendar.monthrange(year, m + 1)[1]))


def seconds(delta):
    return delta.days * DAY + delta.seconds


def vested(role, origin, now):
    check_time(now)
    if role not in P["vesting"]["grants"]:
        raise ValueError("not a vesting grant")
    months = P["vesting"]["months"]
    completed = min(months, (now.year - origin.year) * 12 + now.month - origin.month)
    if completed < 0:
        return 0
    if month(origin, completed) > now:
        completed -= 1
    return 0 if completed < P["vesting"]["cliff_months"] else allocations()[role] * completed // months


def scheduled(origin, now):
    check_time(now)
    duration = seconds(month(origin, P["reserve"]["months"]) - origin)
    elapsed = max(0, min(duration, seconds(now - origin)))
    return allocations()["security"] * elapsed // duration


def genesis_component(launch, recipients, *, production=False):
    """Emit only the economic component. Production deliberately has no fixture fallback."""
    if production:
        raise ValueError("production disabled: require reviewed chain address/authority verification")
    check_policy()
    origin = utc(launch)
    if set(recipients) != set(allocations()) | {"company_revenue"}:
        raise ValueError("exact genesis recipient roles required")
    if any(not isinstance(v, str) or not re.fullmatch(r"dev-only:[a-z0-9-]{1,50}", v)
           for v in recipients.values()) or len(set(recipients.values())) != len(recipients):
        raise ValueError("requires unique synthetic development recipients")
    return {"environment": "development-only", "launch": launch, "policy_sha256": POLICY_HASH,
            "cap_atlv": str(cap_atlv),
            "restricted_atlv": {k: str(v) for k, v in allocations().items()},
            "recipients": dict(recipients),
            "reserve_end": month(origin, P["reserve"]["months"]).isoformat(),
            "vesting_anniversaries": [month(origin, m).isoformat() for m in range(
                P["vesting"]["cliff_months"], P["vesting"]["months"] + 1)]}


def verify_genesis_component(component):
    if component != genesis_component(component["launch"], component["recipients"]):
        raise ValueError("genesis policy mismatch")
    return True


def concentration(affiliated, total):
    """Use voting power controlled, not just tokens owned, incl. delegated stake."""
    integer(total)
    integer(affiliated, total)
    if not total:
        return {"bps_floor": None, "below_target": False}
    return {"bps_floor": affiliated * BPS // total,
            "below_target": affiliated * BPS < total * P["staking"]["affiliated_power_exclusive_limit_bps"]}


def check_raise(old_bps, new_bps, announced_at, effective_at, last_raise_at):
    rules = P["staking"]
    for t in (announced_at, effective_at, last_raise_at):
        check_time(t)
    for x in (old_bps, new_bps):
        integer(x, rules["max_commission_bps"])
    if (effective_at < announced_at or (new_bps > old_bps and (
            new_bps - old_bps > rules["max_daily_raise_bps"] or
            seconds(effective_at - announced_at) < rules["raise_notice_seconds"] or
            seconds(effective_at - last_raise_at) < DAY))):
        raise ValueError("commission change exceeds rate or notice rules")


check_policy()
