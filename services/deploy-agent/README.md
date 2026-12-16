# Staging canary · local validation only

The agent is an imported module, not a network listener. It can promote a single **non-executable static JSON status** in a dedicated administrator-pinned private development directory. It cannot control a node, access a cloud account, execute URLs or commands, restore validator signing state, or change an external system. See [owner trust boundary](../control-plane/THREAT-MODEL.md). Run the executable rehearsal with fresh temporary keys and directories:

```sh
node --test services/control-plane/owner.test.mjs
```

1. Independently review the commit, pinned build, tests, checksums, provenance, SBOM and security findings. These external checks are not automated by this module. Never use the disposable policy for public environments.
2. Use canonical JSON bytes for the status artifact (schema 1, short plain message) and config (audience staging, refreshSeconds 5–300). Generate releasePlan with the reviewed commit and a strictly increasing revision. The exact manifest includes SHA-256 digests, environment, resource, limits, expiration and operational identities.
3. Independent release holders sign the same plan with approve(key, 'release', plan), at least three distinct of five; the owner independently signs approve(ownerKey, 'deploy', plan). No login signature substitutes. Submit only {plan, releases, owner} plus the original bytes to validatePlan. Never pass keys to the agent.
4. Confirm backup, capacity, compatibility and health independently. The checks object is a trusted local operator assertion, **not** telemetry. In a dedicated 0700 directory call promote(dir, policy, signed, artifact, config, checks) within five minutes. It revalidates, locks, reserves a nonce, verifies staged bytes, atomically renames the candidate, checks the active revision and records a receipt. Health here means valid local content, not service availability.
5. Optionally give the console read-only access to active.json and set TALVA_OWNER_CANARY_DIR to the pinned directory when starting serve. The console verifies historical signatures, not rollout freshness. Retain the operation receipt, active digest and highest revision independently in append-only storage. Local storage cannot prevent deletion by its administrator.
6. If interrupted, stop. Compare the authorized/applied receipts with activeStatus and independent records before clearing any stale lock. A missing applied receipt does not prove no promotion. Do not retry a reserved operation. A compatible content rollback uses a new higher revision, new nonce and new approvals. No database migrations, binary updates, fleet orchestration or production release path.

For future validator operations quorumAfterRemoval accepts a trusted snapshot of original voting power, online state and planned removals; halt at or below two thirds remaining. Missing or stale evidence is a stop condition. Never activate another signer until the prior one is fenced and its anti-double-signing history independently reconciled. This module performs no validator operations.
