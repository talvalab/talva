# 03 — Network and explorer

| Surface | Role | Does not prove |
|---|---|---|
| Application endpoint 18545 | TALVA-specific status, accounts, transactions and receipts | A remote operator or site is honest |
| CometBFT endpoint 26657 | Consensus state, blocks, canonical commit responses, validator observations | A browser independently verified quorum signatures |
| TalvaScan local UI | Read-only browsing, status and explanations | An irreversible production settlement |
| Block cache 19414 | Durable observations of canonical local blocks | Independent transaction or state proofs |

The consensus adapter is CometBFT ABCI plus Geth EVM execution. Current
development vote and transaction authorization use ML-DSA-65, while the
underlying network transport is classical. Do not call a valid vote signature
evidence of quantum-resistant transport.

The node prints an application genesis digest used by the SDK. The indexer
computes a separate canonical RPC genesis digest. They cover different
encodings; never paste one in place of the other. Each persisted index must pin
its own expected RPC digest and use a separate database for each genesis.
See the [indexer runbook](../operations/indexer.md).

When reading activity, distinguish a signed submission, pending acceptance,
executed-and-confirmed, and reverted. An EVM revert can consume fees and
nonces. For settlement, check exact fulfilled destination and amount on the
correct chain and independently verify finalized evidence before using it
outside the local demo.

For local latency profiles use `make bench`. Document CPU, peer topology,
sample count, workload, timing window and whether checks observed receipts or
verified finality independently. Do not extrapolate this single host to a
geographically distributed network.
