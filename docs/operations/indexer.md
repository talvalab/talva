# TalvaScan local finalized-block cache

Run on Node.js 24 with the built-in SQLite module. It reads a local CometBFT RPC and persists a network-bound, contiguous finalized block cursor with pagination, transactional idempotence and contradiction detection. It waits one block before importing and checks the canonical commit response agrees with the block at the same height. It does not independently validate signatures, full state, application receipts, indexing coverage beyond blocks, or PostgreSQL readiness.

```sh
node services/indexer/server.mjs --show-genesis
# Compare the reported canonical RPC digest to the expected local genesis independently.
TALVA_GENESIS_SHA256=<verified-64-hex-fingerprint> node services/indexer/server.mjs .local/blocks.sqlite
curl --fail http://127.0.0.1:19414/health
curl --fail 'http://127.0.0.1:19414/v1/blocks?limit=20'
```

The RPC fingerprint is not the node application’s hash of the raw genesis file. The app hash is the SDK signing pin; the indexer hashes the canonically sorted RPC genesis JSON. Do not mix them. Use one private DB per network. The Make target names the local DB by the RPC fingerprint. The health response distinguishes RPC tip and persisted cursor. An inconsistent finalized observation stops the running indexer and suppresses data queries; preserve its logs and DB before restart. Do not expose development RPC or use this service for external settlement. Tests use synthetic RPC data, not validator signatures.
