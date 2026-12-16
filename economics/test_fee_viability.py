from decimal import Decimal as D
import unittest
from economics.fee_viability import scenario


class TestFeeViability(unittest.TestCase):
    def test_hypothetical_budget_without_staking_subsidy(self):
        r = scenario(D(".02"), 10000, D("300"), D("60"), D("30"))
        self.assertEqual(r["gross"], D("200"))
        self.assertEqual(sum(r["revenue"].values()), r["gross"])
        self.assertEqual(r["revenue"]["operator"], D("28"))
        self.assertEqual(r["revenue"]["company"], D("20"))
        self.assertEqual(r["break_even_payments"]["operator"], 107143)
        self.assertEqual(r["all_buffered_minimum"], 133929)

    def test_zero_operator_revenue_cannot_cover_nonzero_cost(self):
        r = scenario(D(".02"), 10000, D("300"), D("60"), D("30"), commission=D("0"))
        self.assertIsNone(r["all_buffered_minimum"])

    def test_self_stake_participates_only_in_rewards(self):
        r = scenario(D(".02"), 10000, D("300"), D("60"), D("30"), self_stake_fraction=D(".0625"))
        self.assertEqual(r["revenue"]["operator"], D("35"))
        self.assertEqual(r["break_even_payments"]["operator"], 85715)

    def test_requires_nonnegative_finite_assumptions(self):
        for fee in (D("0"), D("-1"), D("NaN"), D("Infinity")):
            with self.assertRaises(ValueError):
                scenario(fee, 10000, D("300"), D("60"), D("30"))
