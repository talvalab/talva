# Talva cryptographic upgrades

Talva can keep its PoS/BFT agreement mechanism when changing how accounts prove
ownership. Changing which signatures make a transaction valid still changes a
consensus rule. The current devnet fixes both the account suite and the
validator key type. A settings change on one node would risk disagreement.

## Offline checks in this checkout

Run from the repository root with Node.js 24.24.0. The checks use disposable
keys in memory without RPC access, secret files or ledger writes.

```sh
node packages/crypto-policy/preflight.mjs
node --test packages/crypto-policy/rotation.test.mjs
node packages/crypto-policy/preflight.mjs ml-dsa-87
```

The [preflight](../../packages/crypto-policy/preflight.mjs) checks selected
source markers, signs and verifies a sample native transfer with the SDK, and
checks that the SDK refuses key version 2. It also runs the local key-change
model. Exit 0 indicates agreement with the expected development baseline.
Exit 2 reports drift or an unsupported comparison target. Exit 1 indicates
invalid input or a failed probe. Every successful report includes
`liveActivation: false`. Markers locate code to review. They cannot detect
every new route, inspect a deployed binary or certify a node.

The last command deliberately exits 2. It estimates the effect of ML-DSA-87
using [FIPS 204, Table 2](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf#page=26).
The example transfer uses a 370-byte body, a single sender and no sponsor.
The calculation keeps the [v1 hex encoding and gas formula](../../protocol/transaction.md).

| Suite | Public key bytes | Signature bytes | Envelope bytes | Extra intrinsic gas |
|---|---:|---:|---:|---:|
| ML-DSA-65, measured locally | 1,952 | 3,309 | 10,900 | 0 |
| ML-DSA-87, size estimate only | 2,592 | 4,627 | 14,816 | 15,664 |

The estimate excludes CPU cost, transport, block limits, repeated signatures
and wire changes. No ML-DSA-87 verification or performance test runs here.
Changing parameter sets within one family does not establish independent
protection if the underlying family fails.

## Rehearsal for an intact account

The [local model](../../packages/crypto-policy/rotation.mjs) exercises the
[two-authority proposal](innovation-research.md#4-two-authority-key-migration--research-only).
It uses two independently generated ML-DSA-65 keys. Both must sign identical
bytes in a laboratory-only domain binding chain, genesis, original account,
current nonce, old and proposed policy fingerprints, key versions, activation
height and expiry. The model requires an independently trusted current snapshot.
It cannot infer whether a key has been stolen or a vault is open.

Before height 100 the fixture waits. At heights 100 through 120 it can model a
first rotation, preserving the original ID and advancing the version and nonce.
After height 120 the unexecuted proposal expires. These are arbitrary fixture
heights. Governance approval and its notice period are separate prerequisites.
Reusing the same intent against the updated snapshot fails. The simulation
does not modify the SDK, signer, account state, genesis or validator set.

## What must change before a real migration

| Scope | Dependency and review |
|---|---|
| Account | [Admission](../../chain/cmd/talvad/state.go) derives the account ID from the submitted key and fixes version 1. Preserve the initial ID and handle, then resolve the active key and suite from versioned state. Exercise registration, balances, delegation and nonces through restart. |
| Signer and clients | Bind both policy versions to the same approved bytes in the native wallet, SDK and any recovery or sponsor path. Make old session and invoice approvals expire under explicit rules. Recheck issuer signatures, contract assumptions and key backup restoration. |
| Validators | [Genesis](../../chain/cmd/talvad/main.go), [updates](../../chain/cmd/talvad/app.go) and [reward attribution](../../chain/cmd/talvad/rewards.go) use the fixed CometBFT key implementation. Verify vote, proposal, evidence, light client and historical block support separately. Changing the validator suite may require a new engine build. |
| Other keys | Inventory peer identity and transport, release signing, governance, treasury and merchant credentials separately. Account migration does not rotate them. |

1. Publish the precise implementation, suite IDs, limits, artifact hashes and
   transition rules. Prohibit runtime verifier uploads and fallback to classical
   authorization. Check interoperability with independent implementations and
   published vectors. Measure execution and storage before adopting new sizes.
2. Follow the provisional [governance requirements](../../MASTER_PROMPT.md#27-protocol-governance-and-upgrades),
   including at least two-thirds of total active bonded voting power, independent
   operator rollout and a minimum seven-day activation delay. Heights alone
   cannot guarantee the time delay. These gates are design requirements.
3. Rehearse before, at and after activation on disposable validators. Replay
   pending and offline payments, cancellations, mixed client versions, restarts
   and network interruptions. Compare state roots and preserve historical
   verification under the rules that applied at each height. Require an
   unsupported node to halt safely at the boundary.
4. Stop before activation if evidence is incomplete. After finality, repair
   forward through reviewed coordination. Never rewind finalized history.

## If an algorithm is already compromised

The model refuses an ordinary rotation when prior authority is untrusted.
An attacker could also provide a replacement key and sign with a broken
algorithm. A separate recovery policy must have been committed before the
failure and remain independently trustworthy. Without one, safe automatic
reassignment is unavailable. The operator console has no recovery authority.
For planning principles see [NIST CSWP 39](https://csrc.nist.gov/pubs/cswp/39/considerations-for-achieving-cryptographic-agility/final).
