# Owner review of a local status canary

This optional development workflow updates one static JSON status in a private staging directory. It has no process launcher, migration, remote deployment, validator or fund-transfer operation. Only use a disposable policy, operator-controlled paths, non-sensitive sample messages and the dedicated test environment described in the [Owner Console runbook](README.md).

## Enroll a fixed source

Use Node 24.24 on Linux. Prepare the console as usual. With the development owner folder in `D`, run the following from the repository root.

```sh
umask 077
C="$(mktemp -d)"
printf '%s\n' "$C"
TALVA_OWNER_CANARY_DIR="$C" TALVA_OWNER_CANDIDATE="$C/candidate.json" \
  node services/control-plane/cli.mjs serve "$D/control" "$D/seal.bin"
```

Use normalized absolute paths outside the checkout and web roots. The canary directory and candidate parent must belong to the effective service user and have mode 0700. Files must have mode 0600 and one link. Symlinks are rejected. The candidate can live directly in the canary directory or a separate dedicated folder. Keep operator paths isolated from all upload handlers, signing keys, console state and other writers. Configure only `TALVA_OWNER_CANARY_DIR` for a read-only view of an existing verified release.

Before requesting the promotion, create an encrypted backup and complete the isolated restore drill in the Owner Console. At challenge and confirmation, the console requires a verified drill with a backup no older than 24 hours.

## Assemble and transfer the reviewed bundle

1. Independently check the 40-character lowercase commit, provenance, build, test results, security findings, available capacity, compatibility and local health. Choose a new positive integer revision higher than any previous release. Establish the highest revision using independent records.
2. Prepare the exact UTF-8 bytes using `canonical` from [policy.mjs](policy.mjs). Both artifact and config are strings containing canonical JSON. The artifact uses schema 1 and a short plain status message. The configuration audience is staging and its refresh interval is 5 to 300 seconds.
3. Generate the manifest with `releasePlan(policy, {commit, revision}, Buffer.from(artifact), Buffer.from(config))` from the [staging agent](../deploy-agent/agent.mjs). It binds the commit, revision, hashes, instance, epoch, operation and a five-minute window. Transfer only the manifest, reviewed content and public verification information to the offline signers.
4. At least three distinct holders of the five release keys independently verify and sign the same manifest with `approve(key, 'release', plan)`. The owner separately reviews and signs it with `approve(ownerKey, 'deploy', plan)`. Keep every private key off the console. Collect only detached proofs. Test keys generated on one host cannot demonstrate independent custody.
5. After independently confirming all four preflight conditions, assemble the following bundle on a trusted operator workstation. The checks record operator assertions. The separate console backup gate verifies its own evidence.

```js
const artifact = canonical({schema: 1, message: 'Staging ready'})
const config = canonical({audience: 'staging', refreshSeconds: 30})
// The signers reviewed the exact bytes above.
const signed = {plan, releases, owner}
const checks = {backup: true, capacity: true, compatible: true, healthy: true}
const bytes = Buffer.from(canonical({signed, artifact, config, checks}))
const digest = sha(bytes)
```

Use a trusted offline transfer for the bytes and an independent channel for the digest. Keep the file at or below 48 KiB. Do not append a newline. Install it as a fresh mode 0600 temporary file owned by the service user in the destination directory, verify its SHA-256, then rename it atomically to the fixed candidate path. Never place keys in this directory.

## Review and reconcile

The private view reports `unavailable` for an absent candidate, `invalid` for rejected contents or inconsistent state, `ready` for a verified fresh candidate and `applied` for an exact active match. A completed release remains verifiable after its signing window closes.

Use the normal offline challenger to approve the additional `promote` action. Compare the digest against the independently transferred value and check commit, revision, expiry, operation, artifact digest and configuration digest. This extra owner approval expires in 60 seconds. The original five-minute window must also remain open. The service rereads the file, validates release and deployment proofs, checks all preflight assertions and compares the entire reviewed summary before calling the staging agent.

Retain the active digest, highest revision, audit head and authorization and application receipts independently. The adapter verifies up to 256 receipt pairs per journal, including historical plan approvals. Only the active and candidate artifacts have content bytes available for validation. Stop before reaching the journal limit and plan a reviewed archival transition. A locked or interrupted rollout needs manual reconciliation. Preserve evidence and verify the active state before any further action. Never clear a live lock or reuse a reserved operation. Review a fresh higher revision for a corrective release.

The trusted local clock, directory administration and the owner process remain part of the security boundary. A host administrator can replace a complete local history. Compare independent checkpoints on recovery or owner rotation. A successful local check establishes static content and signature consistency only.

```sh
node --test services/control-plane/staging.test.mjs services/control-plane/desk.test.mjs
```
