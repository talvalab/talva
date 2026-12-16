# One local CPU work round

This exercise distributes an existing budget of 9 test TLV among three disposable development accounts. It runs on one computer. The participants are local processes, the work is synthetic and the payout uses the sender's registration grant. The demonstration changes no issuance or consensus rules. It has no cash value, public miner or earnings promise.

## Start

From a Linux or WSL checkout with Node 24.24.0 and locked contracts dependencies installed, follow the [devnet guide](../operations/devnet.md) to start a fresh `talva-devnet-1` with `make devnet-up`. Keep the supervisor open. Use the [Split Pay instructions](split-pay.md) to verify the genesis digest independently against the initializer and local genesis file.

In a second Bash terminal at the repository root, set the same trusted pin. The default local application API starts at port 18545. If you launched the four nodes manually using the same test offset, set `TALVA_DEVNET_OFFSET` accordingly. For example, offset 600 uses ports 19145, 19155, 19165 and 19175. You can also supply the first local API as `TALVA_RPC=http://127.0.0.1:19145`. If both settings are present they must agree.

```sh
read -r -p 'Verified local genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
node scripts/work-round.mjs --disposable
```

This is an explicit request to perform one bounded foreground CPU search and submit test transactions. No key inputs or wallet permissions are accepted. Keep the job fingerprint printed to standard error separately from the round files.

## What happens

1. The tool checks the pinned network on four loopback APIs and reserves a fresh directory for this genesis. The job commits to a random round ID, the registered-address format, an ordered roster, the budget and an 8-bit SHA-256 target.
2. Each worker tries nonces 0 through 7,499, for 22,500 attempts overall. Equal effort can produce unequal numbers of accepted proofs. The original reports are compared individually against the submitted work. A missing, duplicated, invalid or extra proof stops the run. A worker with zero accepted proofs also stops this specific three-way exercise.
3. The tool registers three fresh workers and an independent disposable payer. [Split Pay](../../contracts/consumer/split.mjs) deploys the development contract and submits one atomic payout to the three workers. The recipients split exactly 9 test TLV in proportion to accepted proofs. One payout fee is paid by the sender. Four registration fees and the initial deployment fee are separate.
4. All four local nodes must agree on the payout receipt, sender, contract, worker registrations and credited balances. The command prints the receipt ID, height, allocations in atlv, inclusion counts, fee and verification results. One TLV equals 10¹⁸ atlv. It exits without leaving any miner running.

## Read-only recovery

Use a new terminal with the same verified `TALVA_GENESIS` and port settings. Keep the same devnet running.

```sh
node scripts/work-round.mjs --status
```

This reads the saved proofs, rechecks all three reports and asks the nodes for the existing payment. It performs no search, registration, signing, submission or file writes. If the process stopped after submitting but before saving its final observation, the underlying Split Pay journal can still identify the payment.

The local artifacts are in `.local/work-round/<genesis>/`. They contain `job.json`, three `worker-N.json` reports, `round.json`, a manifest of the commitment, plan hash and registration IDs, and on successful completion `observed.json` with the sender's additional setup fees. Use [the Split Pay page](http://127.0.0.1:4173/split/) on the local gateway to check a saved round and individual report against the original fingerprint. You can also use the manual CLI from the [Split Pay walkthrough](split-pay.md).

An incomplete directory deliberately prevents a second automatic job on the same genesis in this checkout. If a run stops before a usable manifest or payment journal exists there may be nothing to reconcile. Unknown outcomes must stay unresolved until confirmed. Preserve both `.local/work-round/` and `.local/split-pay/`. Do not remove a reservation, move the records to another checkout for resubmission or retry on timeout. Later transfers to the accounts can prevent reconciliation. Locks are local to this workspace and cannot stop someone from manually submitting another transfer elsewhere.

The three reports and the round are produced on one host. Comparing them detects discrepancies between copies. It cannot prove that the coordinator independently received all work or that records were never replaced together. Four local RPC responses do not establish independent finality. Stop the supervisor with Ctrl+C after checking the result and discard the disposable state.

For isolated command and accounting tests run `node --test contracts/tests/work-round.test.mjs`.
