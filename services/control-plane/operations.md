# Signed maintenance for local company sites

The eight split development listeners can temporarily return a generic HTTP 503. Each signed instruction targets one of `network`, `scan`, `wallet`, `market`, `docs`, `pay`, `studio` or `pass`. This affects subsequent HTTP requests to that listener, including its local API callbacks. It cannot revoke previously loaded pages, stop validators, change ledger state or authorize a transfer. Other listeners and independent wallet applications remain separate.

## Disposable rehearsal

Use Node 24.24 on Linux with the [Owner Console development setup](README.md). Use disposable keys and a trusted clock. After `dev-init`, stop the console before initializing the journal. Set `D` to the development owner folder. Keep the site files outside it, outside web roots and outside synced folders.

```sh
umask 077
S="$(mktemp -d)"
printf '%s\n' "$S"
TALVA_SITE_OPERATIONS="$S/ops" \
  node services/control-plane/cli.mjs site-trust "$D/control" "$D/seal.bin" "$S/pin.json"
TALVA_SITE_OPERATIONS="$S/ops" TALVA_OWNER_SITES_PORT=4173 \
  node services/control-plane/cli.mjs serve "$D/control" "$D/seal.bin"
```

In a separate terminal, set `S` to the site folder printed above. Supply only the site pin and journal. Keep the seal, signer material, TLS secrets and private accounting state away from the site process.

```sh
TALVA_SITE_OPERATIONS="$S/ops" TALVA_SITE_TRUST="$S/pin.json" \
  node apps/site/sites-dev.mjs
```

These same-host rehearsal commands demonstrate the boundary at the application level. For process isolation give the site account read-only access to the dedicated pin and journal using filesystem permissions. Use a dedicated profile for the private console. Never use these services on a public interface.

1. Verify the owner certificate and sign in as described in the console runbook. Confirm the network, instance and owner fingerprint independently.
2. Request a pause for a single site. Review the site, mode, expected revision, issue time and duration with the offline signer. The owner must approve the complete challenge within 60 seconds. Pauses last 60 to 3600 integer seconds measured from the signed issue time.
3. Check the site and an unaffected neighbor. For example, `curl -I http://127.0.0.1:4176/` checks market and `curl -I http://127.0.0.1:4174/` checks scan. Scoped listeners return `X-Talva-Site`. A paused or unverifiable listener returns HTTP 503 and `Retry-After: 30` without exposing approval details.
4. Review and sign a new resume command with the current revision and duration zero, or wait for automatic expiration. Expiration preserves the revision. A new pause requires a fresh signed challenge.

With both variables absent the public sites retain their normal flow. Partial configuration is rejected. The aggregate preview lacks per-site isolation and rejects this configuration. Keep other unguarded previews stopped during a rehearsal.

## Protect a website from Attack signals

Use this control only after independently confirming a problem with one of
the enrolled development listeners. The [optional website counters](edge-signals.md)
are unsigned. An observed refusal can be a harmless mistake. Neither those
counters nor console warnings can select a target or initiate a pause.

1. Open **Attack signals**, then **Protect a website**. Check the latest
   snapshot. Only responding local listeners with a verified control journal
   appear as new pause targets.
2. Choose one site and retype its identifier exactly. The identifier
   `network` means the company website. It grants no control over the
   blockchain. A refresh clears an unfinished selection.
3. Select **Review 5-minute pause**. Read the full `maintenance` challenge
   on the offline signer. Check the site, `pause` mode, expected revision,
   issue time and 300-second duration. Cancel to leave service unchanged.
   A verified approval affects all new HTTP requests to that listener,
   including ordinary visitors and local API calls.
4. Check for **HTTP 503 observed** and a normal response from a neighboring
   site. **Pause unconfirmed** means the latest listener check did not match
   the signed instruction. Investigate the pin, journal and listener.
5. Use **Review reopening** and sign a fresh `resume` with the new revision
   and zero duration to restore service early. Otherwise the pause expires
   five minutes after issue. Refresh and verify the listener responds.

Accepted commands use the same maintenance audit and revision sequence as
**Site controls**. This mechanism does not identify or block an individual
visitor. It cannot configure a public firewall, change DNS, halt consensus
or restrict independent wallets.

## Integrity and recovery

The existing owner ML-DSA-65 domain binds the complete maintenance challenge to the development origin, instance, network, epoch, key ID, nonce, 60-second confirmation window and exact data. The console retains the actual session binding in memory. The signed maintenance challenge carries a null session tag. Site processes verify the public pin and signed snapshot locally. Browser responses carry neither the pin nor the proof.

Publication uses one writer lock per site, an append-only sequence of SHA-256 command digests and a replaced signed snapshot. The first row commits to the site and pinned policy. Each new revision must match the current sequence length. Readers remember the previously observed prefix. The owner service also compares the sequence with its separate encrypted revision record. This development journal supports 4096 revisions per site per epoch. Plan a separately reviewed migration before reaching the limit.

A torn publication, stale snapshot or lost file can suspend service. Stop the affected processes, preserve the journal and encrypted control state, and reconcile them with independent backups and audit checkpoints. Never clear a lock until the prior writer is proven stopped. An owner rotation requires stopping old listeners, creating a new journal and pin for the new epoch, verifying the new fingerprint, then restarting. A clock rollback, replacement of all state and trusted pins, or compromise of the host falls outside the guarantees. An independent trusted checkpoint is necessary to detect whole-host rollback.

Run the scoped tests from the repository root.

```sh
node --test services/control-plane/operations.test.mjs apps/site/maintenance.test.mjs apps/site/site.test.mjs apps/site/sites.test.mjs
```
