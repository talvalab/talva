"""Deterministic hypothetical annual sensitivities. Never connects to a chain."""
from datetime import timedelta
import json
from pathlib import Path
import re

from economics.accounting import (P, ROOT, BPS, UNIT, POLICY_HASH, amount, display, integer, digest,
                          allocations, cap_atlv, month, scheduled, split_fee, utc, unique, vested,
                          concentration)

DEFAULT = ROOT / "scenarios/stress.json"
# USD per TLV has 8 decimal places. Accounting units are 10^-26 USD.
USD = UNIT * 10**8
NAMES = {
    "launch_utc", "start_month", "paid_tx_per_day", "company_paid_tx_per_day",
    "average_net_fee_tlv", "usd_per_tlv", "company_share_bps", "founder_stake_tlv",
    "company_stake_tlv", "external_delegated_to_company_tlv", "released_program_tlv",
    "staking_participation_bps", "operator_commission_bps", "company_uptime_bps",
    "reserve_release_bps", "annual_operating_usd", "annual_grants_usd",
    "annual_service_cost_usd", "annual_optional_service_revenue_usd", "sale_liquidity_tlv",
    "sale_execution_usd_per_tlv", "sale_slippage_bps", "sale_cost_bps"
}


def scenarios(file=DEFAULT):
    file = Path(file)
    if file.stat().st_size > 1024 * 1024:
        raise ValueError("scenario file exceeds 1 MiB")
    obj = json.loads(file.read_text(encoding="utf-8"), object_pairs_hook=unique)
    if (set(obj) != {"format", "base", "scenarios"} or obj["format"] != "talva-scenario-v1"
            or not isinstance(obj["scenarios"], dict) or not 1 <= len(obj["scenarios"]) <= 256
            or not isinstance(obj["base"], dict) or set(obj["base"]) != NAMES):
        raise ValueError("invalid scenario set")
    result = {}
    for name, delta in obj["scenarios"].items():
        if (not re.fullmatch("[a-z][a-z0-9-]{0,64}", name) or not isinstance(delta, dict)
                or not set(delta) <= NAMES):
            raise ValueError("invalid scenario name or overrides")
        result[name] = obj["base"] | delta
    return result


def usd_str(n):
    # Signed nearest cent, half up, for reporting only.
    return display((-1 if n < 0 else 1) * ((abs(n) * 100 + USD // 2) // USD), 2)


def simulate(a):
    if set(a) != NAMES:
        raise ValueError("unknown or missing scenario field")
    origin = utc(a["launch_utc"])
    start = month(origin, integer(a["start_month"], 960))
    end = start + timedelta(days=365)
    paid = integer(a["paid_tx_per_day"], 10**12)
    self_paid = integer(a["company_paid_tx_per_day"], paid)
    count = paid * 365
    fee = integer(amount(a["average_net_fee_tlv"]))
    fiat = integer(amount(a["usd_per_tlv"], 8), 10**22)
    for k in NAMES:
        if k.endswith("_bps"):
            integer(a[k], BPS)
    rate = integer(a["company_share_bps"], P["company_fee_cap_bps"])
    commission = integer(a["operator_commission_bps"], P["staking"]["max_commission_bps"])
    # Floor per transaction BEFORE extrapolating, even in sensitivity mode.
    parts = split_fee(fee)
    redirected = parts["company"] - fee * rate // BPS
    parts["company"] -= redirected
    parts["rewards"] += redirected
    fees = {k: v * count for k, v in parts.items()}
    if fees["burn"] + fees["ecosystem"] > cap_atlv:
        raise ValueError("annual restricted accumulation exceeds genesis")
    full = scheduled(origin, end) - scheduled(origin, start)
    released = full * a["reserve_release_bps"] // BPS
    pool = fees["rewards"] + released

    # Founder self-stake here is delegated to a company-operated validator.
    # All remaining stake is independent. Neither role receives a special multiplier.
    owner = integer(amount(a["founder_stake_tlv"]), vested("founder", origin, start))
    firm = integer(amount(a["company_stake_tlv"]), vested("company", origin, start))
    delegated = integer(amount(a["external_delegated_to_company_tlv"]))
    program = integer(amount(a["released_program_tlv"]), allocations()["community"] + allocations()["ecosystem"])
    eligible = vested("founder", origin, start) + vested("company", origin, start) + program
    bonded = eligible * a["staking_participation_bps"] // BPS
    affiliated = owner + firm + delegated
    integer(affiliated, bonded)
    if bonded - owner - firm > program:
        raise ValueError("insufficient released independent program balances for external stake")
    if not bonded:
        raise ValueError("scenario requires some bonded stake; zero-eligibility cases use Reserve")
    if fees["burn"] + fees["ecosystem"] > eligible - bonded + released:
        raise ValueError("aggregate stress case would exhaust modeled liquid supply")
    votes = concentration(affiliated, bonded)
    # Company active on the stated fraction of work; independent operators always active.
    # Inactive intervals redistribute to independent validators. Without any independent
    # operator the margin of safety cannot be inferred, so reject this topology.
    if affiliated == bonded:
        raise ValueError("at least one independent bonded unit must remain")
    gross = pool * affiliated * a["company_uptime_bps"] // (bonded * BPS)
    operator = gross * commission // BPS
    delegator = gross - operator
    founder_rewards = delegator * owner // affiliated if affiliated else 0
    firm_rewards = delegator * firm // affiliated if affiliated else 0
    third_party = delegator - founder_rewards - firm_rewards
    if third_party and not delegated:
        # No external delegation: assign the last unit to a real participating owner.
        if firm:
            firm_rewards += third_party
        else:
            founder_rewards += third_party
        third_party = 0

    sponsor_cost = fee * self_paid * 365
    recycled = parts["company"] * self_paid * 365
    company = fees["company"] + operator + firm_rewards
    def money(k):
        return integer(amount(a[k], 2), 10**20) * (USD // 100)
    expenses = sum(money(k) for k in ("annual_operating_usd", "annual_grants_usd", "annual_service_cost_usd"))
    service = money("annual_optional_service_revenue_usd")
    result = (company - sponsor_cost) * fiat + service - expenses
    liquidity = integer(amount(a["sale_liquidity_tlv"]))
    execution = integer(amount(a["sale_execution_usd_per_tlv"], 8), 10**22)
    sold = min(max(0, company - sponsor_cost), liquidity)
    if sold and not execution:
        raise ValueError("positive sale requires an explicit execution price")
    gross_sale = sold * execution
    after_slippage = gross_sale * (BPS - a["sale_slippage_bps"]) // BPS
    sale = after_slippage * (BPS - a["sale_cost_bps"]) // BPS
    tlv = {
        "protocol_fees": count * fee, "external_payer_fees": count * fee - sponsor_cost,
        "company_paid_fees": sponsor_cost, "company_fee_receipts": fees["company"],
        "company_fee_from_external_payers": fees["company"] - recycled,
        "recycled_company_fee": recycled, "ecosystem_fee": fees["ecosystem"], "burn": fees["burn"],
        "fee_reward_pool": fees["rewards"], "scheduled_for_period": full,
        "reserve_released": released, "reserve_deferred": full - released,
        "restricted_reserve_end": allocations()["security"] - scheduled(origin, start) - released,
        "all_validator_gross": pool, "company_validator_gross": gross,
        "company_operator_commission": operator, "company_validator_delegator_rewards": delegator,
        "founder_staking_rewards": founder_rewards, "company_staking_rewards": firm_rewards,
        "external_delegator_rewards_at_company": third_party, "other_validators_gross": pool - gross,
        "company_gross_receipts": company, "company_net_after_sponsorship": company - sponsor_cost,
        "company_tokens_sold_scenario": sold, "bonded": bonded,
        "known_affiliated_power": affiliated, "founder_vested_end": vested("founder", origin, end),
        "company_vested_end": vested("company", origin, end)
    }
    usd = {"company_fee_receipts_mark": fees["company"] * fiat,
           "company_gross_receipts_mark": company * fiat, "sponsorship_mark": sponsor_cost * fiat,
           "company_expenses": expenses, "service_revenue": service,
           "illustrative_operating_result_before_tax": result,
           "founder_vested_paper_value": tlv["founder_vested_end"] * fiat,
           "illustrative_sale_before_costs": gross_sale, "slippage": gross_sale - after_slippage,
           "sale_costs": after_slippage - sale, "illustrative_net_sale_proceeds": sale}
    return {
        "period_start_utc": start.isoformat(), "period_end_exclusive_utc": end.isoformat(),
        "policy_sha256": POLICY_HASH, "input_sha256": digest(a),
        "mode": "policy" if not redirected and rate == P["fee_bps"]["company"] else "counterfactual",
        "affiliated_power_bps_floor": votes["bps_floor"], "below_concentration_target": votes["below_target"],
        **{k + "_tlv": display(v) for k, v in tlv.items()},
        **{k + "_usd": usd_str(v) for k, v in usd.items()},
        "actual_founder_distributions": "not observed",
        "actual_realized_proceeds": "not observed"
    }
