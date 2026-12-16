# Owner Console backup rehearsal

This development exercise runs on a private POSIX filesystem. Use a fresh
disposable console with the development policy bound to HTTPS on `127.0.0.1`.
The standalone commands below need Node 24.24.0. They create their own
temporary stores and fresh keys, without starting a server or contacting a
chain.

```sh
umask 077
node --test services/control-plane/continuity.test.mjs
node services/control-plane/continuity-cli.mjs --disposable
```

The CLI verifies a fresh ML-DSA-65 approval for each action. It creates one
snapshot, appends another audit event, reopens the snapshot in an isolated
directory, verifies the result against the active audit chain and checks
that the later event survived. It closes and reopens the live test store,
prints a status summary and removes the temporary directory. It accepts no
paths, key material, URLs or restore destinations. This checks the local
storage path. Console authentication and session tests run separately.

## Reading the dashboard

| State | Meaning |
| --- | --- |
| `empty` | No committed backup in this store. |
| `ready` | The latest encrypted snapshot was validated during creation. It still needs a separate drill. |
| `verified` | The latest snapshot passed an isolated drill against the same policy and its original audit prefix. |
| `invalid` | Verification failed, state is unavailable, or the active policy changed. Treat coverage as unknown. |

`backupAt` and `drillAt` are local Unix timestamps in milliseconds or null.
`integrity` is true for a verified drill, null when there is no drill for the
latest backup, and false for invalid status. `count` shows the number of
validated local snapshots. An invalid status suppresses timestamps and
returns a zero count. These fields reveal no keys, file paths, account
references, audit digests or balances.

A later backup clears the displayed drill result until that new snapshot
passes a drill. Subsequent accounting entries do not appear in older
snapshots. Review the timestamp before relying on coverage.

## Signed actions and storage

The [server](server.mjs) authenticates the owner and verifies the fresh
step-up challenge. The [continuity module](continuity.mjs) is an internal
storage helper. It receives a locked store, the control directory and the
32-byte sealing key already held in memory. The caller runs `backup(now)`
or `drill(now)` inside the same synchronous store change as the accepted
audit row, immediately before appending that row. Use the same timestamp,
action, owner key ID and approval digest for the row. The backup captures
the committed state just before its own acceptance.

- A backup copies only the existing AES-256-GCM `state.enc` bytes into
  `CONTROL/backups/NNNN.enc`. It first reopens a scratch copy through
  [loadState](ledger.mjs) and compares the complete state to the locked
  in-memory value. The archive excludes the seal, private signing keys,
  unlock files, lock, TLS material and network data.
- Each action creates a new `NNNN.json` record with action, timestamp,
  ciphertext and policy digests, and an HMAC-SHA-256 tag. The tag binds
  those fields to the console instance, prior tag, owner ID, audit position
  and pre-action audit head. The tag uses a distinct domain with the
  existing seal. Keep both records and ciphertext private.
- A drill uses only the latest snapshot. It reopens a fresh, isolated copy,
  verifies the current public policy and exact audit prefix, closes the
  scratch store and removes the scratch files. It never starts a listener,
  replaces the live store or restores a previous authority.
- Every status check verifies accepted action rows, file inventory,
  metadata tags and ciphertext digests. The writer requires owner-only
  directories (`0700`) and regular single-link files (`0600`). Use a direct
  path with no symbolic links. New files are created exclusively and synced.
- The journal permits 256 actions, up to 8 MiB per encrypted snapshot and
  64 MiB of ciphertext in total. Reads and writes are synchronous. Keep
  the test dataset small. There is no pruning, overwrite or automatic
  retention rollover.

## Failure handling and limits

A journal write and the live audit commit are separate filesystem changes.
An interrupted commit can leave an orphaned record or ciphertext. Missing,
extra and inconsistent archive files block further actions. Stop the
disposable instance, preserve its files privately and compare independent
checkpoints before investigating. Do not remove locks, rewrite metadata,
serve a recovered copy or discard audit rows to force a passing status.
After a legitimate policy rotation, a snapshot under the former policy
shows as invalid. The console can still issue a backup challenge. Confirming
it rechecks the entire archive and writes a snapshot under the current
policy only if all previous records authenticate. A challenge alone gives
no assurance that the archive is intact. Run a fresh drill after the new
snapshot succeeds.

The archive shares the local host and storage with the test console. A
lost seal prevents reopening the data. A compromised seal can authenticate
forged local history. Rolling back both the store and the entire archive
together requires independent evidence to detect. This exercise provides
no off-host durability, independent freshness proof, disaster recovery,
production restore, custody authorization or chain finality assurance.
