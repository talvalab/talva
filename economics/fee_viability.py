"""Off-chain comparative scenario, in one consistent reference currency."""
import argparse
import json
from decimal import Decimal, ROUND_CEILING

D = Decimal


def scenario(average_fee, payments, validator_cost, company_cost,
             ecosystem_cost, commission=D("0.20"), self_stake_fraction=D("0"),
             safety_buffer=D("1.25")):
    numbers = (average_fee, validator_cost, company_cost, ecosystem_cost,
               commission, self_stake_fraction, safety_buffer)
    if not all(isinstance(n, Decimal) and n.is_finite() and n >= 0 for n in numbers):
        raise ValueError("finite nonnegative Decimal inputs required")
    if type(payments) is not int or payments < 0 or average_fee == 0:
        raise ValueError("nonnegative count and positive average fee required")
    if commission > 1 or self_stake_fraction > 1 or safety_buffer < 1:
        raise ValueError("invalid commission, self-stake or reserve buffer")
    operator_fraction = commission + (1 - commission) * self_stake_fraction
    cuts = dict(operator=D("0.70") * operator_fraction,
                delegator=D("0.70") * (1 - operator_fraction),
                company=D("0.10"), ecosystem=D("0.10"), burn=D("0.10"))
    costs = dict(operator=validator_cost, company=company_cost, ecosystem=ecosystem_cost)
    gross = average_fee * payments
    revenues = {key: gross * cut for key, cut in cuts.items()}

    def minimum(cost, cut, buffer):
        if not cost:
            return 0
        if not cut:
            return None
        return int((cost * buffer / (average_fee * cut)).to_integral_value(rounding=ROUND_CEILING))

    floors = {key: minimum(cost, cuts[key], D(1)) for key, cost in costs.items()}
    buffers = {key: minimum(cost, cuts[key], safety_buffer) for key, cost in costs.items()}
    return dict(gross=gross, revenue=revenues, break_even_payments=floors,
                buffered_payments=buffers, **{
                    "all_buffered_minimum": None if None in buffers.values() else max(buffers.values())
                })


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--fee", type=D, default=D("0.02"))
    p.add_argument("--payments", type=int, default=10000)
    p.add_argument("--validator-cost", type=D, default=D("300"))
    p.add_argument("--company-cost", type=D, default=D("60"))
    p.add_argument("--ecosystem-cost", type=D, default=D("30"))
    p.add_argument("--commission", type=D, default=D("0.20"))
    p.add_argument("--self-stake-fraction", type=D, default=D("0"))
    args = p.parse_args()
    print(json.dumps(scenario(args.fee, args.payments, args.validator_cost, args.company_cost,
                              args.ecosystem_cost, args.commission, args.self_stake_fraction),
                     default=str, indent=2))


if __name__ == "__main__":
    main()
