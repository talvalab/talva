"""Deterministic policy vectors, stress tests and cross-output consistency checks."""
from datetime import timedelta
import csv
import json
from pathlib import Path
import random
import tempfile
import unittest

from economics.accounting import (
    P, ROOT, UNIT, allocations, amount, cap_atlv, check_raise, concentration,
    display, genesis_component, month, scheduled, split_fee, utc, verify_genesis_component, vested
)
from economics.generate import generate
from economics.rewards import FeeJournal, Operator, Reserve, distribution, snapshot, supply
from economics.simulator import DEFAULT, scenarios, simulate
from economics.simulator.__main__ import export

T = utc("2028-02-29T00:00:00Z")
S = timedelta(seconds=1)
A = (Operator("a", (("delegate", 3), ("self", 1))),)
B = (Operator("b", (("b", 4),), 1000),)


def commit(r, now, validators=A):
    c = snapshot(r.last, now, validators, r.chain, r.height + 1)
    return r.finalize(now, validators, c)


class PolicyTests(unittest.TestCase):
    def test_loaded_policy_and_allocation_vectors(self):
        self.assertEqual(10**27, cap_atlv)
        self.assertEqual({"security": 5 * 10**26, "ecosystem": 2 * 10**26, "founder": 10**26,
                          "company": 10**26, "community": 10**26}, allocations())
        for key, expected in {"company": (3, 5, 0), "community": (5, 9, 604800)}.items():
            r = P["custody"][key]
            self.assertEqual(expected, (r["required"], r["signers"], r["delay_seconds"]))

    def test_generated_views_and_fail_closed_genesis(self):
        for name, data in generate().items():
            self.assertEqual(data.encode(), (ROOT / "policy" / name).read_bytes())
        dev = json.loads((ROOT / "policy/genesis.dev.json").read_bytes())
        self.assertTrue(verify_genesis_component(dev))
        dev["restricted_atlv"]["security"] = "0"
        with self.assertRaises(ValueError):
            verify_genesis_component(dev)
        with self.assertRaises(ValueError):
            genesis_component(dev["launch"], dev["recipients"], production=True)
        with self.assertRaises(ValueError):
            genesis_component(dev["launch"], {})
        with self.assertRaises(ValueError):
            genesis_component(dev["launch"], dict.fromkeys(dev["recipients"], "dev-only:same"))

    def test_amount_canonical_and_bounds(self):
        for n in [0, 1, 9, 10, 10**18, 10**27]:
            self.assertEqual(amount(display(n)), n)
        for s in ["1.0000000000000000001", "1.", ".3", "0x11", "1e-5", "-1", True, 1.0, "０", " 0", "00"]:
            with self.assertRaises(ValueError):
                amount(s)
        for bad in [-1, True, 2.5, cap_atlv + 1]:
            with self.assertRaises(ValueError):
                split_fee(bad)

    def test_fee_vectors_and_fuzz(self):
        rng = random.Random(116)
        self.assertEqual(split_fee(19), {"company": 1, "rewards": 16, "ecosystem": 1, "burn": 1})
        for n in [*range(120), cap_atlv, *(rng.randrange(cap_atlv) for _ in range(10000))]:
            parts = split_fee(n)
            self.assertEqual(sum(parts.values()), n)
            self.assertEqual((parts["company"], parts["ecosystem"], parts["burn"]), (n // 10,) * 3)
            self.assertEqual(parts["rewards"], 7 * (n // 10) + n % 10)

    def test_sponsored_batch_revert_and_replay(self):
        journal = FeeJournal()
        journal.post("sponsored-batch", base=103, priority=8, refund=11, payer="sponsor", status="success")
        journal.post("reverted", base=50, priority=1, refund=1, payer="user", status="revert")
        journal.post("refunded", base=90, refund=90, payer="user", status="success")
        for txid, base, refund, state in [("reverted", 7, 0, "success"), ("future", 1, 2, "success"),
                                          ("not-included", 1, 0, "pending")]:
            with self.assertRaises(ValueError):
                journal.post(txid, base=base, refund=refund, payer="user", status=state)
        self.assertEqual(len(journal.ids), 3)
        self.assertEqual(journal.collected, 150)
        self.assertEqual(journal.totals, {"company": 15, "ecosystem": 15, "burn": 15, "rewards": 105})
        self.assertEqual(journal.extant, cap_atlv - 15)

    def test_vesting_month_end_and_no_precliff(self):
        self.assertEqual(month(T, 12), utc("2029-02-28T00:00:00Z"))
        self.assertEqual(month(T, 48), utc("2032-02-29T00:00:00Z"))
        t = utc("2027-01-31T05:06:07Z")
        self.assertEqual(month(t, 2), utc("2027-03-31T05:06:07Z"))
        for role in ("founder", "company"):
            self.assertEqual(0, vested(role, T, month(T, 12) - S))
            self.assertEqual(25_000_000 * UNIT, vested(role, T, month(T, 12)))
            series = [vested(role, T, month(T, m)) for m in range(60)]
            self.assertEqual(sorted(series), series)
            self.assertEqual(100_000_000 * UNIT, series[48])
            self.assertEqual(series[48], series[-1])
        with self.assertRaises(ValueError):
            vested("security", T, T)

    def test_weighted_rounding_and_operator_separation(self):
        self.assertEqual(distribution(100, A),
                         {("a", "a", "commission"): 20, ("a", "delegate", "stake"): 60,
                          ("a", "self", "stake"): 20})
        self.assertEqual(distribution(1, A + B)[("a", "delegate", "stake")], 1)
        for n in range(500):
            self.assertEqual(n, sum(distribution(n, A + B).values()))
        with self.assertRaises(ValueError):
            Operator("x", (("bad", 4), ("bad", 2)))
        with self.assertRaises(ValueError):
            Operator("x", (("bad", 4),), 2501)

    def test_raise_notice(self):
        ok = T + timedelta(days=7)
        check_raise(2000, 2100, T, ok, T)
        for new, effective, prior in [(2101, ok, T), (2100, ok - S, T), (2100, ok, ok - S), (2501, ok, T)]:
            with self.assertRaises(ValueError):
                check_raise(2000, new, T, effective, prior)

    def test_concentration_boundary(self):
        self.assertFalse(concentration(0, 0)["below_target"])
        self.assertFalse(concentration(20, 100)["below_target"])
        self.assertTrue(concentration(1999, 10000)["below_target"])

    def test_supply_views_do_not_add_claims(self):
        rows = supply(burned=9, restricted=100, bonded=200, unbonding=30, excluded_liquid=20)
        self.assertEqual(rows["total_extant"] + rows["burned"], cap_atlv)
        self.assertEqual(rows["spendable"], cap_atlv - 339)
        self.assertEqual(rows["circulating_estimate"], cap_atlv - 359)
        with self.assertRaises(ValueError):
            supply(burned=1, restricted=cap_atlv, bonded=0, unbonding=0, excluded_liquid=0)


class ReserveTests(unittest.TestCase):
    def test_schedule_endpoints_and_leap_year(self):
        self.assertEqual(scheduled(T, T - S), 0)
        self.assertEqual(scheduled(T, month(T, 144)), 500_000_000 * UNIT)
        self.assertLess(scheduled(T, month(T, 144) - S), 500_000_000 * UNIT)
        self.assertEqual(scheduled(T, month(T, 145)), 500_000_000 * UNIT)

    def test_churn_preserves_backlog(self):
        r = Reserve(T, "fixture")
        first = commit(r, T + 30*S)
        self.assertEqual(sum(first[0][1].values()), r.limit)
        self.assertEqual(r.pending, scheduled(T, T + 30*S) - r.limit)
        second = commit(r, T + 31*S, B)
        self.assertEqual(first[0][0], second[0][0])
        self.assertEqual({key[0] for key in second[0][1]}, {"a"})
        for sec in range(32, 40):
            commit(r, T + sec*S, B)
        self.assertEqual(r.pending, 0)
        self.assertEqual(r.entitled, r.distributed)

    def test_unearned_gap_and_empty_eligibility(self):
        r = Reserve(T, "fixture")
        self.assertEqual(commit(r, T + 31*S), [])
        self.assertEqual(commit(r, T + 32*S, ()), [])
        self.assertEqual(r.unearned, scheduled(T, T + 32*S))
        commit(r, month(T, 145))
        self.assertEqual(r.distributed, 0)
        self.assertEqual(r.restricted, r.unearned)
        self.assertEqual(commit(r, month(T, 145) + S), [])

    def test_snapshot_replay_and_tampering_rejected_atomically(self):
        r = Reserve(T, "fixture")
        expected = snapshot(T, T + S, A, "fixture", 1)
        for wrong in [snapshot(T, T + S, B, "fixture", 1), snapshot(T, T + S, A, "other", 1),
                      snapshot(T, T + S, A, "fixture", 2)]:
            with self.assertRaises(ValueError):
                r.finalize(T + S, A, wrong)
        self.assertEqual(r.height, 0)
        r.finalize(T + S, A, expected)
        with self.assertRaises(ValueError):
            r.finalize(T + S, A, expected)
        self.assertEqual(r.height, 1)

    def test_deterministic_outage_trace(self):
        def run():
            rng = random.Random(9)
            r = Reserve(T, "fixture")
            paid = 0
            for _ in range(1000):
                now = r.last + S * rng.choice([1, 2, 4, 6, 26, 60, 3000])
                postings = commit(r, now, rng.choice([A, A+B, B, ()]))
                block_value = sum(sum(v.values()) for _, v in postings)
                self.assertLessEqual(block_value, r.limit)
                paid += block_value
                self.assertEqual(r.restricted + paid, allocations()["security"])
                self.assertEqual(sum(e.remaining for e in r.queue), r.pending)
                self.assertEqual(r.entitled, paid + r.pending + r.unearned)
            return paid, r.unearned, r.pending
        self.assertEqual(run(), run())


class SimulatorTests(unittest.TestCase):
    def test_five_master_examples_and_stress_cases(self):
        rows = {k: simulate(v) for k, v in scenarios().items()}
        for name, total in [("reference", "36500"), ("one-million", "365000"),
                            ("ten-million", "3650000"), ("half-cent", "182500"), ("tenth-cent", "365000")]:
            self.assertEqual(rows[name]["company_fee_receipts_mark_usd"], total)
        self.assertEqual(rows["no-fees-after-reserve"]["all_validator_gross_tlv"], "0")
        self.assertEqual(rows["sponsored-only"]["company_fee_from_external_payers_tlv"], "0")
        self.assertEqual(rows["offline"]["company_operator_commission_tlv"], "0")
        self.assertEqual(rows["thin-market"]["illustrative_net_sale_proceeds_usd"], "1072.91")
        self.assertFalse(rows["low-participation"]["below_concentration_target"])
        self.assertTrue(rows["reference"]["below_concentration_target"])
        self.assertEqual(rows["counterfactual-zero-company-fee"]["mode"], "counterfactual")
        for row in rows.values():
            self.assertEqual(sum(amount(row[k + "_tlv"]) for k in
                                 ("company_fee_receipts", "ecosystem_fee", "burn", "fee_reward_pool")),
                             amount(row["protocol_fees_tlv"]))
            self.assertEqual(amount(row["company_validator_gross_tlv"]),
                             sum(amount(row[k + "_tlv"]) for k in ("founder_staking_rewards",
                                 "external_delegator_rewards_at_company", "company_staking_rewards",
                                 "company_operator_commission")))

    def test_input_failures(self):
        base = scenarios()["reference"]
        for k, x in [("operator_commission_bps", 2600), ("company_share_bps", 1001),
                     ("reserve_release_bps", 10001), ("start_month", 0),
                     ("company_paid_tx_per_day", 100001), ("average_net_fee_tlv", 0.005),
                     ("unknown", 0), ("founder_stake_tlv", "999999999"),
                     ("paid_tx_per_day", True), ("sale_liquidity_tlv", "42")]:
            with self.assertRaises(ValueError, msg=k):
                simulate(base | {k: x})

    def test_evidence_roundtrip(self):
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            p = Path(tmp)
            n = export(DEFAULT, p)
            self.assertEqual(scenarios(p / "assumptions.json"), scenarios())
            with (p / "scenarios.csv").open() as f:
                self.assertEqual(len(list(csv.DictReader(f))), n)
            for name in ("scenarios.csv", "report.md", "assumptions.json"):
                self.assertEqual((p / name).read_bytes(), (ROOT / "evidence" / name).read_bytes())


if __name__ == "__main__":
    unittest.main()
