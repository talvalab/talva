# TALVA Independent Mode · devnet observer

A read-only operator tool for the fixed `talva-devnet-1` network. It keeps a
usable **observation** available if a configured endpoint stops responding; it
does not independently verify finality, run a light client, send transactions,
start a public network, or authorize merchants to deliver an order. Local
fallback means **your local validator's API**, not a fallback to an unpinned
public endpoint. No node role, relay, server or background polling is started
by this CLI.

## Run

1. Start the disposable devnet as documented in [the operations guide](../../docs/operations/devnet.md).
   The supervisor prints the private development directory. Use the generated
   `node0/config/genesis.json` from **your verified local test directory**,
   not a genesis returned by the endpoint you are trying to check.
2. Derive the two known pins from that file:

   ```sh
   node services/network-observer/observer.mjs --pins /path/to/devnet/node0/config/genesis.json
   ```

   `appGenesisSha256` hashes the file bytes, including whitespace, as talvad
   identifies its genesis. `cometGenesisSha256` hashes a key-sorted JSON
   representation of the parsed genesis object to match Comet's RPC view.
   These are different pins; a matching chain name alone is not sufficient.
3. Save a private config JSON, replacing both placeholder strings with the
   exact 64-character lower-case hexadecimal pins:

   ```json
   {
     "network": "talva-devnet-1",
     "appGenesisSha256": "<raw file sha256>",
     "cometGenesisSha256": "<canonical Comet genesis sha256>",
     "minHeight": 2,
     "maxAgeMs": 30000,
     "sources": [
       {"label": "primary", "kind": "endpoint", "app": "http://127.0.0.1:18545", "comet": "http://127.0.0.1:26657"},
       {"label": "backup", "kind": "endpoint", "app": "http://127.0.0.1:18555", "comet": "http://127.0.0.1:26667"},
       {"label": "local", "kind": "local-node", "app": "http://127.0.0.1:18565", "comet": "http://127.0.0.1:26677"}
     ]
   }
   ```

   These three entries simulate distinct routes using one test host; that is
   **not** independent operation or geography. In future operator deployments
   use only explicitly approved same-chain endpoint pairs: canonical HTTPS for
   non-loopback URLs, or numeric loopback for local data. Never accept config
   or endpoints supplied by an untrusted website or remote request.
4. Run the CLI:

   ```sh
   node services/network-observer/observer.mjs /path/to/private-observer.json
   ```

   Exit 0 means a fresh matching observation, not verified settlement. Exit 2
   means missing, rejected, conflicting, or invalid configuration. A selected
   local entry is labeled `local-node`; the output always states
   `independentlyVerified: false`.

## Fail-closed behavior and limits

- Configured sources only: 1–4 paired endpoints. Query only `GET /v1/status`,
  `GET /genesis` and `GET /status`; no redirects, credentials, automatic peer
  discovery or mixed remote/loopback pair. Per request: 2.5 s total deadline
  and 256 KiB body cap. No retry amplification within a check.
- Verify both genesis pins, chain identity, catch-up status, configured
  minimum height, app/consensus height proximity and block freshness. Age
  uses the observer's local clock; set that clock accurately. A stale or
  wrong chain observation is never returned as the selected route.
- Try configured endpoint order, then the explicitly listed local node.
  Same-height observed root or block-hash disagreement halts without
  picking a winner. A long-running imported `Observer` instance also
  remembers its prior heights and latches disagreement until the operator
  explicitly restarts after investigating. The one-shot CLI does not
  persist its high-water mark or conflict flag; set a known minimum height,
  and do not treat rerunning after a disagreement as remediation.
- A source can echo the expected genesis and report invented status. The
  tool compares only reported hashes at equal heights, does not reconcile
  different-height branches, and does not bind the app header or node
  state to verified PQ commits. Never use this output as payment proof,
  consensus evidence, funding authorization, or an SLA. An authenticated
  state proof plus a trusted PQ finality verifier is future work. The
  repository's existing runtime still listens on loopback; remote HTTPS
  configuration is a future operator option, not a public server setup.

## Verification

```sh
node --test services/network-observer/observer.test.mjs
python3 services/network-observer/live_check.py
```

The ten Node regression tests use ephemeral loopback HTTP fixtures. They
cover endpoint allowlists, paired pins, two fallback modes, no implicit
endpoints, stale/behind/clock checks, contradiction handling, redirect
refusal and body limits. The optional live check runs four disposable
validators on one host with synthetic devnet keys, independently derives
both pins from the local generated file, stops only its primary process,
observes a configured backup and local fallback, and rejects either wrong
pin. This is not a test of independently operated or geographically
separated validators.
