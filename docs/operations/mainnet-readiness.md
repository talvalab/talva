# Talva mainnet readiness

**Decision on 16 December 2026 — hold public chain activation.** The operator
has requested mainnet. This checkout can produce development blocks only.
There is no production identity to give a wallet, peer or explorer.
Publishing informational websites is a separate operation. Do not advertise
a deposit address, a working seed, a live TLV balance or a final block height
from this build.

## What the current code permits

| Area | Evidence in this checkout | Condition for proceeding |
| --- | --- | --- |
| Network identity | [Transaction validation](../../chain/cmd/talvad/state.go#L266) requires [`talva-devnet-1`](../../chain/cmd/talvad/state.go#L19), `771811` and the local genesis hash. [EVM execution](../../chain/cmd/talvad/evm.go#L108) also fixes that numeric ID. | Approve a distinct production identity and genesis. Verify them consistently across consensus, execution, wallet, SDK, proof verifier and explorer. Reject signatures and addresses from every test network. |
| Discovery | [Node configuration](../../chain/cmd/talvad/main.go#L34) binds to loopback and disables peer exchange. [Startup](../../chain/cmd/talvad/main.go#L126) creates a fixed local peer list. The [CLI](../../chain/cmd/talvad/main.go#L246) supports only local initialization and startup. | Implement and test a discovery service with its own peer identity and no validator keys. Have a fresh node discover peers and reach the pinned chain with one discovery endpoint absent. A DNS record alone cannot perform this role. |
| Validators | [Initialization](../../chain/cmd/talvad/main.go#L58) generates all four validators, peer keys and operator identities under one local home. [Startup](../../chain/cmd/talvad/main.go#L112) requires a local validator signer. | Rehearse with at least four independent operators using separate hosts, networks and signer custody per the [release checklist](launch.md). Demonstrate rejoin, recovery and minority partition behavior. Multiple IP addresses on one VPS share its failure domain. |
| TLV distribution | [Initial state](../../chain/cmd/talvad/main.go#L98) divides the one-billion-TLV cap among five pools and deducts four synthetic 1,000 TLV bonds from community inventory. [Registration](../../chain/cmd/talvad/state.go#L283) grants 100 development TLV before fees to each new account from the same pool. [Example recipients](../../economics/policy/genesis.dev.json) are placeholders. | Remove development grants from production execution. Approve actual public recipients, restrictions, bonds, fees and the initial transaction funding mechanism. Reconcile every base unit against the [supply invariant](../../chain/cmd/talvad/state.go#L179). |
| First wallets | The [SDK](../../packages/sdk/index.ts#L34) and [desktop signer](../../apps/wallet-desktop/src/tx.hpp#L10) encode `tlvdev1` addresses. The [signing review](../../apps/wallet-desktop/src/tx.hpp#L66) rejects other networks. | Release a reviewed production wallet with a distinct address format. Verify backup recovery, refusal, exact transaction review and cross-network rejection on actual target devices. Holders create their own wallets. Only verified public destinations belong in an allocation manifest. |
| Authorization and proofs | [Genesis](../../chain/cmd/talvad/main.go#L65) restricts consensus keys to ML-DSA-65. [Transaction checks](../../chain/cmd/talvad/state.go#L266) enforce the account suite. [Peer transport](../../chain/README.md) remains classical. [Talva Proof](../../chain/cmd/talva-proof/verify.go#L20) checks inclusion only through height 256 and [rejects validator changes](../../chain/cmd/talva-proof/verify.go#L166). | Independently review all authorization paths. Test changing voting power, validator rotation, continuity across upgrades and independent verification of execution and state. Keep unsupported paths disabled. |
| Operations | [Owner policy](../../services/control-plane/policy.mjs#L59) requires a development environment. The [deployment agent](../../services/deploy-agent/agent.mjs#L23) authorizes a static staging status artifact only. | Verify signed production artifacts and rollback compatibility. Restrict owner controls to company services. Keep consensus, user funds, treasury thresholds and release approval independent of owner access. |

## Local checks and their limits

Run these read-only checks from the repository root. On Windows AMD64 with
Python 3.13.5 the following results were observed on 16 December 2026.

| Command | Result | Interpretation |
| --- | --- | --- |
| `python -B -m economics.generate --check` | Exit 0 | The generated policy files match the reference model. This does not validate production recipients, vesting execution or any ledger balance. |
| `python -B scripts/release_gate.py` | Exit 2 | All 11 [gate records](../launch-gates.json) read `not_approved`. The [guard](../../scripts/release_gate.py) always refuses activation in this development checkout. Editing the status fields cannot create release authority. |

No production identities, signatures, transfers, servers or external
approvals were tested by these commands. See [verification](../verification.md)
for the scope of previous development runs.

## Evidence for the first public block

1. Bind the exact source revision, release digests, genesis bytes, economics,
   validator powers, peer identities and supported features in a reviewable
   release manifest. Keep unapproved optional services disabled.
2. Record independent review, an isolated distributed rehearsal, successful
   restore and signer continuity checks against that release. Resolve
   discrepancies before the production ceremony.
3. Obtain the [release decision](owner-handoff.md) against those exact
   artifacts. Operators independently verify the genesis and release digests
   before enabling their respective signers.
4. Compare the first committed block ID and voting power evidence from
   independent operators. Reconcile the first application result against the
   following header commitment and approved allocations before enabling
   deposits. If evidence disagrees, keep customer operations suspended,
   preserve the original state and investigate. Never reset a live signer
   or silently replace genesis.
