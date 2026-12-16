# Talva • illustrative 365-day sensitivities

Not a forecast, ledger, investment recommendation or promise of income. No live prices or payments.
TLV quantities are exact under the model. USD marks are hypothetical and rounded to cents.
The marked operating result is before tax; it is not cash. Sale proceeds are a separate sensitivity,
not additional income. Actual founder distributions and realized proceeds were not observed.

Policy SHA-256: `d4c2690881d1bbaa43c1bce8d062b7f8ca61620104c141650fdba42ca2ab32c3`

Scenario | Annual fees TLV | Reserve released TLV | Gross company fee USD | Operating result USD | Net sale USD | Affiliated voting power (bps, floor) | Below target?
---|---:|---:|---:|---:|---:|---:|---:
reference | 365000 | 41638147.387634040611453342 | 36500 | 355477.46 | 0 | 200 | True
low-participation | 365000 | 41638147.387634040611453342 | 36500 | 7363781.94 | 0 | 5000 | False
concentrated | 365000 | 41638147.387634040611453342 | 36500 | 10292818.19 | 0 | 4420 | False
loss-of-demand | 4380 | 20819073.693817020305726671 | 8.76 | -42363.19 | 0 | 200 | True
after-reserve | 21.9 | 0 | 2.19 | -45997.66 | 0 | 222 | True
no-fees-after-reserve | 0 | 0 | 0 | -46000 | 0 | 222 | True
sponsored-only | 365000 | 41638147.387634040611453342 | 36500 | -19522.54 | 0 | 200 | True
thin-market | 365000 | 41638147.387634040611453342 | 36500 | 355477.46 | 1072.91 | 200 | True
offline | 365000 | 41638147.387634040611453342 | 36500 | -9500 | 0 | 200 | True
counterfactual-zero-company-fee | 365000 | 41638147.387634040611453342 | 0 | 319295.44 | 0 | 200 | True
one-million | 3650000 | 41638147.387634040611453342 | 365000 | 704010.7 | 0 | 200 | True
ten-million | 36500000 | 41638147.387634040611453342 | 3650000 | 4189343.14 | 0 | 200 | True
half-cent | 1825000 | 41638147.387634040611453342 | 182500 | 510381.12 | 0 | 200 | True
tenth-cent | 3650000 | 41638147.387634040611453342 | 365000 | 704010.7 | 0 | 200 | True

## Reading the report

The reference rate is not a market quote. Counterfactual scenarios do not alter protocol policy.
Low participation can breach the voting concentration target even when allocations are unchanged.
The no-fees-after-reserve case exposes a zero validator budget, not a sustainable security guarantee.
The full split, staking rewards, costs and hypothetical sale accounting are in scenarios.csv.
Use assumptions.json for the full inputs including the time origin; consult economics/README.md for methodology.
