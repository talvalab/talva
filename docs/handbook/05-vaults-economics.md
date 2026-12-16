# 05 — Vaults, delayed transfers, inheritance and economics

A delayed transfer is a commitment to a specific recipient and amount. It
cannot be called settled before the required time. The opt-in test vault can
reject early release and allows the owner to cancel an unclaimed grant under
its rules. It has no automatic send feature. The beneficiary needs an explicit
claim; inactive accounts do not prove death or legal succession.

Use `npm --prefix contracts run demo:vault` on a fresh local chain. Observe
the lock, early rejection, refund, and inability to cancel twice. Isolated EVM
tests can advance controlled time; a wall-clock wait and behavior under
congestion are distinct tests. Do not deploy this vault with real assets.

## Proposed watcher: a separate phase

Prototype one known vault with a locally validating client or authenticated
finalized application state. ABCI events shown by an RPC are not themselves
proof of event commitment. Even a valid inclusion proof does not prove a range
is complete. For gaps display **coverage unknown**. The watcher never needs the
spending key and must not redirect value. First prove current state and
reaction time, then consider history and compact filters.
See [design and sources](../architecture/innovation-research.md).

## TLV issuance

Read [exact rules and simulator](../../economics/policy/POLICY.md).
The reference simulator is not the chain or a token price forecast.
Separate total supply, initial allocation, vested availability, fee revenue,
reward accrual, reserve releases and net burn in every report. A numeric
private development ledger or simulation does not establish market value,
profit, investor commitments or independently verified circulating supply.
