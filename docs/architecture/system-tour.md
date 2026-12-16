# How a TLV transfer moves through Talva

A successful `POST /v1/tx` returns `pending`. What has the node checked at that
point? When can a reader see the new balance? What can a second program verify
without trusting the node's receipt?

Follow **0.25 test TLV** from the [development SDK](../../packages/sdk/index.ts)
through four local validators to the recipient’s balance. This is the transfer in
[the integration script](../../scripts/live-proof.mjs). The entire exercise
runs on one host with fresh disposable accounts and loopback services. Keep
real keys and funds out of this environment.

## Runtime map

The [supervisor](../../scripts/devnet.py) creates a new development home,
initializes one genesis and launches four `talvad` processes. Each process
embeds CometBFT and a Go application. CometBFT calls the
application through its in-process Application Blockchain Interface (ABCI). Each validator has its own
ledger snapshot, signer state and peer identity.

```mermaid
flowchart TD
    Client["SDK and disposable signer"] -->|Signed envelope| API
    Scan["TalvaScan gateway"] -->|Receipts and accounts| API
    Scan -->|Blocks and validators| RPC
    Proof["Talva Proof"] -->|Block and commits| RPC
    Indexer["Optional SQLite indexer"] -->|Blocks and commits| RPC
    subgraph Node["One talvad process"]
        API["Application HTTP API"] -->|BroadcastTxSync| Comet["CometBFT"]
        RPC["CometBFT RPC"] --> Comet
        Comet -->|ABCI| App["Talva state machine"]
        App -->|Commit| Ledger[("Local ledger.json")]
        API -->|Read committed state| App
    end
    Comet <-->|Loopback peers| Others["Three other talvad processes"]
```

Arrows show who initiates a request. The [node configuration](../../chain/cmd/talvad/main.go)
assigns validator zero ports `18545` for the application, `26657` for CometBFT
RPC and `26656` for peer traffic. Add `10 × i` for validator index `i` on a
[standard devnet](../operations/devnet.md). Loopback limits reachability. The API
still relies on other programs on the host behaving as trusted clients.

| Component | What it does |
| --- | --- |
| [CometBFT and the ABCI application](../../chain/cmd/talvad/app.go) | CometBFT orders transactions through proof-of-stake consensus. The application validates proposals, executes the agreed order and persists each result. |
| [TalvaScan](../../apps/explorer/README.md) | Its [read-only gateway](../../apps/site/server.mjs) queries the node directly. A transaction lookup can show block metadata with the receipt marked unavailable. |
| [Block indexer](../../services/indexer/server.mjs) | Separately caches contiguous blocks in SQLite through at most the RPC tip minus one. It checks block and commit consistency without verifying validator signatures. |
| [Talva Proof](../../chain/cmd/talva-proof/verify.go) | Checks transaction inclusion against a trusted genesis and signed headers. A saved proof can be checked offline. |

The explorer, indexer and verifier can all be offline while the validators
continue committing blocks.

## Which identity is signed?

Every fresh network here uses `talva-devnet-1` and execution chain ID `771811`.
Those values alone cannot distinguish two runs. The transaction also binds
the SHA-256 digest of the **exact genesis file bytes**. Keep that digest
from the initializer. Without a supplied pin, `Devnet.connect` learns the
digest from its first status response and relies on that node for the initial
choice of network.

The [indexer](../operations/indexer.md) and site gateway use a separate
fingerprint for CometBFT RPC data. They hash the genesis JSON after sorting
object keys. A digest of that representation cannot substitute for the
signer's file digest.

| Form | Construction | Where it belongs |
| --- | --- | --- |
| Account ID | SHA-256 of ASCII `TALVA/account/v1`, one zero byte and the raw ML-DSA-65 public key | Full 64-character lowercase hexadecimal sender or native transfer destination |
| Display address | `tlvdev1`, the account ID and a ten-hex-character checksum | Wallet display and transcription checks |
| EVM handle | `0x` and the final 40 hexadecimal characters of the ID | Execution address for a registered account. Spending requires the full identity and its signature. |

Registration checks proof of possession and rejects an occupied account ID
or handle. The [state machine](../../chain/cmd/talvad/state.go) credits
100 test TLV from the community pool before deducting the registration fee.
The next nonce is `1`. This grant is a development convenience and offers no
protection against one participant creating many accounts.

## Trace the transfer

The script registers two accounts, records the recipient's balance and
prepares `250000000000000000` atlv. One TLV equals 10¹⁸ atlv. The SDK keeps
amounts as decimal strings on the wire and uses integer arithmetic.

```mermaid
sequenceDiagram
    participant S as Test client
    participant A as Node API
    participant C as CometBFT
    participant V as ABCI application
    Note over S: Disposable key stays in the client
    S->>A: Read status and both accounts
    A-->>S: Genesis digest, height, nonce and balances
    S->>S: Validate intent and sign canonical body
    S->>A: POST /v1/tx with signed envelope
    A->>C: BroadcastTxSync
    C->>V: CheckTx on a copy
    V-->>C: Admission result
    alt Rejected
        C-->>A: Error
        A-->>S: HTTP 400
    else Admitted
        C-->>A: Accepted for processing
        A-->>S: Transaction ID and pending
        Note over C,V: If proposed, validators check the ordered block
        C->>V: PrepareProposal on proposer
        C->>V: ProcessProposal on validators
        C->>C: Decide block by voting power
        C->>V: FinalizeBlock then Commit
        Note over A,V: Readers can now see the committed snapshot
        S->>A: Look up receipt and recipient balance
        A-->>S: Local observations
    end
```

The diagram follows the successful block path after admission. It groups
each validator's copy of CometBFT and the application into two roles.
Admission alone gives no inclusion guarantee.

### 1. The client authorizes exact bytes

`prepare` checks the recipient account and reads the sender's nonce.
It sets the last valid height to the observed height plus 100. The
[wire format](../../protocol/transaction.md) encodes the body as an ordered
array of 19 strings. ML-DSA-65 signs the canonical UTF-8 body directly.
The transaction ID is SHA-256 over the complete serialized
`[body,publicKey,signature]` envelope. Even adding a newline breaks the
canonical encoding check.

The script uses an in-memory test signer. The [native wallet](../../apps/wallet-desktop/src/tx.hpp)
has its own review path and supports a narrower set of operations. A test
signature from the SDK gives no evidence of a user's approval in the wallet.

### 2. The node tests the transfer without publishing it

The [HTTP handler](../../chain/cmd/talvad/main.go) limits request size and
applies a [per-node rate limit](../../chain/cmd/talvad/admission.go). A busy
endpoint can return HTTP 429 before the consensus engine sees the request.

`CheckTx` tries the transaction against a copy of the committed state at
the next height. `State.apply` checks the network, account binding, signature,
nonce, expiry and gas budget. For this transfer the recipient must exist,
the amount must be positive and the data field must be empty. The sender
must cover both the value and the maximum fee reservation.

### 3. Validators check the order and commit the result

Two transactions can each pass against the same snapshot while using the
same nonce. `PrepareProposal` applies candidates in order and skips the
conflicting candidate. `ProcessProposal` rejects a proposed block that still
contains both. [TestProposalCommit](../../chain/cmd/talvad/state_test.go)
exercises this distinction with a duplicated registration.

After consensus, `FinalizeBlock` replays the block, [settles rewards](../../chain/cmd/talvad/rewards.go)
using the previous state and preceding commit votes, and stages a new
snapshot. `Commit` writes and syncs a temporary file, renames it and syncs
the directory before publishing the snapshot to readers. The application
hash in header `H + 1` commits to the result of height `H`.

For the two distinct accounts in this example, the recipient gains exactly
0.25 test TLV. The sender pays that amount plus the actual fee and consumes
one nonce. Native gas is `21000 + 4 × signed envelope bytes`. The node
returns the unused fee reservation and checks that all balances, pools,
stake, pending withdrawals, rewards and burned units reconcile to the fixed
supply.

## What the evidence establishes

| Observation | Conclusion and limit |
| --- | --- |
| Matching `txId` and `pending` | The submission passed local admission. On timeout, look up that same ID before considering a retry. |
| `GET /v1/receipts/{txId}` | This node reports a committed execution result. Check the status, sender, destination, value and fee. An [EVM revert](../../chain/cmd/talvad/evm.go) can consume gas and a nonce while discarding contract effects. |
| Matching results from four APIs | The integration script compares transaction ID, height and success, then checks the recipient's exact balance increase on all four nodes. All observations share a host. |
| [Verified inclusion bundle](../handbook/talva-proof.md) | The signed envelope occupies a specific position under the block's transaction root. Execution and account balances remain unverified. |

The verifier checks linked headers from height 1 through a target no higher
than 256. Each commit must have signatures for more than two thirds of the
pinned voting power. With equal power, three of four validators suffice.
The verifier stops if membership or power changes.
Consequently a valid [delegation](../../chain/cmd/talvad/state.go) can
take a later block outside its supported range.

The [recorded local run](../verification.md#four-validators-on-one-machine)
reports the transfer at height 5, four matching observations and HTTP 400
for both a classical signature and a replay. Those results belong to that
specific genesis. A new run will have its own digest and transaction ID.

## Limits of the development build

The [node](../../chain/README.md) uses ML-DSA-65 for transaction authorization
and validator votes. Peer identity and transport remain classical. Whole-state
copies and unpruned receipts limit scale. The validator processes share one
machine and cannot demonstrate independent custody or resilience across
operators.

Use the [threat model](../security/threat-model.md) and
[release assessment](../operations/mainnet-readiness.md) to evaluate the
remaining gaps. A local rehearsal cannot establish an independent audit,
external settlement or readiness for a public network.
