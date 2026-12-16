# Development integration review • 2026-12-12

Scope: Linux local development worktree during integration, Node 24.24.0 and Python 3.12.16. This is a checkpoint, not a clean-clone release qualification, independent security audit or proof of a live public deployment. Follow the [verification log](verification.md) for later runs.

* `make doctor`: reported the executable present, local app 18545 and CometBFT 26657. It is not a network health check.
* `make security-check`: source sanity check passed. It checks selected source files for a limited set of patterns, not all possible key formats or Git history. Git ignore checks confirmed that example node, validator and operator key paths under the default `.local/` tree are excluded. Never upload a development home or backup.
* `python3 scripts/release_gate.py`: seven unapproved gates, exit 2 as intended. A successful development CI result does not approve or sign a release. The Linux workflow reviewed excluded the native wallet build.
* `node --test packages/sdk/test.ts services/indexer/indexer.test.mjs services/control-plane/owner.test.mjs services/payments/merchant.test.mjs services/paymaster/quote.test.mjs`: 16 passed, zero skipped. These isolated tests do not establish the full 22-step acceptance demonstration.
* Offline `bash scripts/go.sh test ./...` compiled talvad with cached dependencies; at this checkpoint it reported no Go test files. Not counted as a passing protocol test.

## Network identity handoff

The application identifies the development chain as talva-devnet-1, numeric chain ID 771811. The initial application digest hashes the genesis file bytes. The indexer and site instead pin SHA-256 of sorted RPC genesis JSON. These are different encodings. Do not use the application digest as the canonical RPC pin. Verify the canonical digest from a trusted local genesis independently before starting the indexer; never reuse a previous network’s database for a new genesis. See the [indexer runbook](operations/indexer.md).
