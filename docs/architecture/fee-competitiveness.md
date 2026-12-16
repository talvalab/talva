# TALVA fee model recommendation

**Status:** off-chain scenario, not a pricing commitment, chain change or mainnet
approval. The development gas price is neither a production floor nor a USD quote.

## Compare matched workflows, not token symbols

[TRON resource guide](https://developers.tron.network/docs/paying-for-resources)
documents 100 sun/Energy and 1,000 sun/Bandwidth when resources have to be bought
by burning TRX. [TRON contract examples](https://developers.tron.network/docs/smart-contract-errors#trc-20-transfer-energy-examples)
illustrate ~64,000/130,000 Energy for USDT transfers with a nonzero/zero
recipient token balance, or around 6.4/13 TRX for Energy alone when buying all
of it by burning. This is not a flat TRON price. Resource quotas, staking,
rental, sponsorship, account state and dynamic Energy change actual cost.
Compare native and token transfers separately, activated and new recipient
state, low and high load, and sponsored vs unsponsored checkout. For a
sponsored transfer count sponsor cost in addition to user out-of-pocket cost
without double counting reimbursement. The existing test sponsorship
charges a fixed token amount based on the signed gas ceiling, not actual gas.
Require a bounded disclosed markup and actual-based reconciliation, or have the
merchant explicitly absorb the cost, before relying on a retail price comparison.
A TRON native transfer can have no
out-of-pocket fee; the goal is competitive total cost, not beating zero.

## Candidate design

- One visible native TLV fee quoted before approval: published nonzero floor
  covering wire bytes and signature effort, metered execution/storage and a
  bounded deterministic congestion component. Sign an exact fee ceiling and
  estimate expiry, refund unused authorized maximum, no percent-of-principal tax.
- Set floors above measured cost per byte, signature check and write. Use bounded
  admission and fees for new state. No public zero-cost faucet or globally
  unlimited sponsorship. Sponsored merchant onboarding has its own caps
  (account, merchant, operation, day), liquidity and abuse controls. A user
  who pays zero does not mean the transaction costs the network zero.
- Retain the proposed 70/10/10/10 split for modelling: 70% total staking rewards
  (operators **and** delegators), 10% company, 10% ecosystem, 10% burn. The
  validator's slice is its commission plus its share of stake; it is not all 70%.
  Accrued company fees are not withdrawable by panel login. If measured cost
  and pessimistic utilisation cannot satisfy a safety margin, compare lower
  burn or documented finite subsidy before higher retail prices. Do not approve
  a permanent subsidy or claim that each operator will profit.
- Working reference target, not a commitment: a few cents for common simple
  payments when load and economics permit, reported as p50 and p95 paid total
  with actual resources, not an TLV/USD peg. Define minimum fees in TLV and
  do not introduce a real-time fiat oracle into consensus for this target.

A concrete **lab calibration**, not an approved fee: at 10⁻⁷ TLV per gas,
64,000 gas is 0.0064 TLV and 158,318 gas is 0.0158318 TLV, before any additional
policy or currency conversion. A 60/40 mix would average 0.01017272 TLV. Increasing
gas-price field widths changes serialized bytes and therefore actual gas; rerun
the native, EVM, wallet and sponsorship vectors at the candidate setting rather
than assuming the same workload prices. Do not activate a pricing change on an
existing devnet with mixed-version validators.

## Cost gate

`python3 -m economics.fee_viability` calculates break-even for illustrative
daily budgets using one reference currency. Example: a USD-equivalent $0.02
average fee and 10,000 paid operations/day yields $200 gross/day. With 20%
operator commission and no self-stake, operators retain $28 aggregate and the
company gets $20, before costs. Assumed daily operating costs of $300
(operators aggregate), $60 (company) and $30 (ecosystem) imply break-even at
107,143, 30,000 and 15,000 paid operations/day respectively under this simplified
model; the 25% coverage buffer makes the binding threshold 133,929/day.
Inputs are fixtures, **not** forecasts, quoted hosting costs or market data.
The model omits per-receipt atlv rounding, temporary reserve emissions, exchange
slippage, delegator capital costs, taxes and individual operator distribution.

Before freezing protocol parameters require verified total per-operator costs,
low/base/high demand, TLV price and liquidity stresses, and sustained workload
results at comparable wallet flows. Publish fee estimate vs paid fee at p50/p95
with independent host and storage measurements. Keep launch unapproved until
both sustainable operator participation and consumer cost targets can be met.
