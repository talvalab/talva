# Operator handoff and launch decision

This runbook prepares an owner decision. It does not grant authority to start a
public network, create a production wallet, distribute test keys or move funds.
See [release gates](launch.md) for the complete approval checklist and
[verification](../verification.md) for already collected evidence.

## Run order

| Phase | Evidence to collect | Stop if |
|---|---|---|
| Private checkout | Source commit, platform versions, verification job links, artifact and checksum manifest. | The artifact was built from a different commit or cannot be verified. |
| Disposable network | Application genesis and canonical consensus genesis recorded independently; validator IDs, height progression and matching application state roots. | Pins disagree, heights stall, or a node appears on another ancestry. |
| User acceptance | Native TLV send and cancel, receipt and recipient delta; separate test-token and staking logs. Run the [Windows manual checklist](../handbook/13-windows-wallet.md) separately. | Ledger delta is missing, sender intent cannot be confirmed, or a retry may duplicate a payment. |
| Operator acceptance | Scope the private console to the intended nodes and designated fee source; compare reported counters with receipts and company/ecosystem pools. Test stale/down/conflict labels. | Receipts cannot be reconciled, replica counters are counted twice, or a console can affect custody or expose private details. |
| Continuity rehearsal | Restore known state on an isolated machine; compare previous block IDs, app roots and receipts, then observe new blocks on the same chain. Verify each signer separately. | Recovery requires a new genesis or duplicate active validator keys. |
| Distributed prelaunch rehearsal | Independent operators and hosts, a minority partition, restore/rejoin, fee and load stress, approved release and incident manifests. | A tested invariant breaks or fallback returns unverifiable data as fact. |
| Release decision | Independent review, issuer/custody sign-offs where applicable, publisher signature, operational owners, signed genesis and explicit owner decision. | Any required sign-off, evidence or rollback plan is missing. |

## Separate responsibilities

- **Owner observer:** reads configured node and fee views; cannot approve
  user transactions, sign votes or move treasury funds.
- **Wallet user:** holds the encrypted vault and confirms supported actions
  inside the native approval surface. Do not give support your credentials.
- **Validator operator:** holds one restricted signer and maintains its
  consensus state. Do not run the same live signer on multiple hosts.
- **Treasury and issuer cosigners:** approve only their documented asset and
  authority; never use dashboard login as a transaction approval.
- **Release authority:** verifies and approves an exact artifact and network
  identity. Passing CI is not release authority.

## Incident triage

- **Unknown send:** pause the sender and reconcile the original transaction ID,
  finalized receipt, nonce and account delta. Do not retry automatically.
- **Node disagreement:** record exact height, both configured sources and
  observed roots; preserve logs and independent references. An unavailable or
  stale node is not proof of a fork. Never automatically rewind finalized state.
- **Suspected key exposure:** stop using the affected approval flow; follow
  [private security reporting](../../SECURITY.md). Do not put a secret or wallet
  backup in an issue or screenshot.
- **Failed restore:** preserve both originals. Do not overwrite verified state
  with ambiguous state; verify a restore in a separate environment before
  enabling senders or signers.
- **Unproven feature:** leave it disabled. An offline bridge plan, shielded
  policy preflight and paper trade are never substitutes for asset movement.

## Acceptance record template

```text
Scope / environment:
Source commit / artifact SHA-256:
Application genesis / consensus fingerprint:
Components and independently confirmed observations:
Run links / timestamps / known limitations:
Recovery drill evidence / unresolved discrepancies:
Owner decision: HOLD | APPROVED FOR THIS EXACT ENVIRONMENT
```

Until a separate recorded public release decision, the environment remains
**private devnet only**.
