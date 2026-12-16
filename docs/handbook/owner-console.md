# Talva Owner Console

This private operator application runs on a dedicated loopback HTTPS origin.
It supports one owner identity. User wallets, release holders, treasury
cosigners, validators and recovery holders have independent roles. No owner
operation can sign a customer payment, issue TLV, replace a validator,
change finality or submit a treasury transaction.

Use this version only on a disposable development network. Never put a wallet
key, seed phrase, passphrase, recovery key or real customer record in any form.
Keep the development identity directory outside the repository and off synced
storage. An operator who can read both the offline key and its development
unlock file can impersonate the owner. Do not reuse that layout for deployment.

## What each page does

| View | Available evidence or command |
| --- | --- |
| Command center | Local node health, recent traffic, warnings, watch balance, pending reviews and optional 15 second refresh |
| Attack signals | Filter blocked console requests by reason and time, and inspect five-minute website counters by listener |
| Degradations | Inspect active problems, observed recoveries, unknown outcomes, maintenance and sampling coverage |
| Block activity | Transaction and interval charts, selected block, direct volume, fees and available outcomes across up to 32 blocks |
| Validators | Configured endpoint health, registered voting power and bond observations |
| Transfer history | Explicitly load up to 100 records of direct transfers and reverted calls, then filter locally by identifier, outcome, amount or watch label |
| Receipt | Read an individual public transaction ID and the local fee attribution |
| Address book | Sign changes to a list of up to twelve watch-only IDs labelled company, founder or external |
| Watch account | Verify a public TLV development address checksum on the client and query a public balance |
| Economics | Observe pools, supply, fees, rewards and a clearly separated [vesting proposal](../../services/control-plane/vesting.md) |
| Company finance | Sign revenue, expense, correcting entries and one monthly expense budget per asset |
| Treasury | Prepare a time-locked proposal, verify detached quorum proofs and record a review |
| Mining rewards | Inspect aggregate work shares, payouts and fee from an operator-pinned historical rehearsal |
| Ecosystem | Inspect the product inventory, simulation limits and selected prior test results |
| Governance | View review counts and past test treasury votes without a consensus voting credential |
| Infrastructure | Monitor the console host's sampled CPU, memory, free disk, runtime, certificate expiry and local nodes |
| Site controls | Check dedicated HTTP listeners and sign a pause or resume per enrolled site |
| Deployments | Read release conditions and review a preapproved static staging change |
| Backups | Sign an encrypted local snapshot or request a separate restore drill |
| Security | Review the last 40 audit records, fingerprint and epoch, revoke sessions |
| Access policy | Check the owner, separate signer groups, recovery threshold and session expiry |
| Emergency | Inspect current warnings, revoke sessions or lock owner access until offline recovery |
| Reports | Sign a checkpoint or export the private accounting and audit record |

## Separate monitoring views

Use **Monitor** in the menu or the two cards in Command center. The dots mark
recent blocked requests or active service issues at the last refresh. Check
the UTC timestamp first. Select **Refresh every 15s** to update while one of
these three views is visible. This does not extend the five-minute session.

### Attack signals

- The console groups rejected POST requests by UTC minute and reason. Select
  a 5, 15 or 60 minute window including the current minute. A warning appears
  at three refusals of one kind in a minute or on rate limiting. Filter by
  sign-in, request validation or operation approval. An expired session or a
  mistake can trigger the same indicators. Compare the times with the
  **Security** audit records before deciding what happened.
- The [optional site counters](../../services/control-plane/edge-signals.md)
  count selected HTTP policy refusals in a separate five-minute window.
  Inspect coverage alongside totals. A missing or stale feed tells you
  nothing about traffic. The console timeline excludes these counters.
- The local collectors store no client identifiers, submitted text, wallet
  addresses, signatures, credentials or request contents. They have no
  visibility into outside firewalls, transit traffic or arbitrary peers.

### Degradations

A service issue has a source, severity and first and last observation.
Repeated samples of the same condition update one entry. **Recovered**
records the first positive follow-up check. A gap longer than 90 seconds,
a missing comparison or unavailable evidence can leave the outcome unknown.
**Other** includes these cases and changes to planned maintenance. An
unexpired signed pause explains only a matching HTTP 503 on that site.
Check coverage, then open **Validators**, **Block activity**,
**Infrastructure** or **Site controls** to inspect the underlying readings.

| Observation | Local alert rule |
| --- | --- |
| Node | Failed or inconsistent readings, identity errors, conflicting same-height data, catch-up, a tip older than 30 seconds or a gap of at least three blocks |
| Block timing | Five successive intervals of at least five seconds, or four successive intervals each at least three seconds and at least twice the median of the preceding eight |
| Website | Missing, unrecognized or unexpected response, pause mismatch or a successful request taking at least 600 ms within the 900 ms deadline |
| Host | CPU at least 90%, free memory below 5%, or storage below 10% free with critical severity below 5% |

The service samples local nodes, website listeners and host resources about
every 30 seconds while running. Primary status and block timing update on
authenticated overview reads. Short incidents can fall between samples.
All durations are observed intervals. The in-memory console retains 60
minute buckets and up to 120 closed events from the last hour. Active
issues remain open while observed. A service restart or backwards clock
change clears this history. The site files have separate retention.

## Start privately

Follow [the operator runbook](../../services/control-plane/README.md) for
initialization, TLS verification, owner sign-in, key rotation and access separation.
Use a private POSIX directory, Node 24.24, OpenSSL and a fresh local development
network. Record both genesis fingerprints from the initializer's file and
compare the local TLS certificate against the one provisioned independently.

Site management, staging, prior reports and account lookups are optional.
Their trusted locations are set by the local operator before startup.
There is no browser endpoint for selecting an arbitrary URL or filesystem path.

- [Enroll scoped site listeners](../../services/control-plane/operations.md).
  Give the web service read-only access to the public verification pin and signed
  site journal. Never grant the site access to the control directory or seal.
  If initial enrollment stops part way through, preserve both outputs,
  investigate and use fresh empty locations for a new ceremony. Never reuse a
  previous epoch's journal. A paused site can still have cached browser content.
- [Prepare one static staging change](../../services/control-plane/staging.md).
  Check the candidate digest, commit, configuration and revision on a separate
  machine. The operator supplies the preflight assertions. The console also
  requires a verified restore drill against a snapshot at most 24 hours old.
- [Create a local backup and test a restore](../../services/control-plane/continuity.md).
  Keep independent off-host copies with distinct custody of the seal.
- [Understand the chain metrics](../../services/control-plane/analytics.md).
  This is node-reported evidence. Signature participation and public throughput
  cannot be inferred from one local supervisor.

### Optional historical evidence

Run [the local rehearsal](labs.md). Independently retain the expected SHA-256
of the original report and its genesis. Check the evidence using the matching
source revision. Set these options only on the private service process.

```sh
export TALVA_OWNER_LABS="/private/path/to/labs-directory"
export TALVA_OWNER_REPORT_SHA256="REPLACE_WITH_64_LOWERCASE_HEX_DIGITS"
```

On startup the service checks the report digest and selected input hashes
before projecting numeric fields. The digest pins a specific file. It cannot
identify an independent author. The dashboard labels these results historical.
No node log, account list, proof payload or worker identity is displayed by
this import. Use an operator-controlled read-only directory. Keep this directory
out of the public site and the signer environment.

## Money, review and audit

Use integer atlv for TLV, tetri for GEL, and cents for EUR and USD. Use short
non-sensitive invoice references. The monthly view applies a correction when
it is posted. A correction references the original entry once and reverses the
exact amount. The expense limit is a tracking budget. There is no foreign
exchange conversion, bank connection or automatic disbursement.

A public watch label records an operator assertion. It cannot establish who
controls an account. Balance reads reveal the chosen public ID to the configured
local RPC. Historical views read only the requested public receipt window.
No account, transaction or ownership search is performed against a remote service.

Send only the exact review proposal to the corresponding signers through an
independently authenticated channel. The company path requires three of five
holders and a 24-hour delay. The community path requires five of nine and a
seven-day delay. Both expire after 14 days. External tools sign the canonical
proposal in the matching company or community domain. Paste a JSON array
containing only the required distinct public signature proofs, each with
`kid` and `signature`. The service checks the quorum and window again when
the owner signs the proof digest. A recorded review does not settle funds.

Report downloads contain plaintext. Encrypt and restrict them immediately.
A signed checkpoint covers the audit prefix at the time of the challenge.
Pin checkpoints away from the console host. Privileged operations require a new
signed challenge after a changed session, identity epoch or expiration.

## Incident procedure

1. If a website needs maintenance, pause only the affected listener. Check its
   response separately and verify a neighboring listener still works.
2. If a browser session may have leaked, revoke all sessions. If the owner key
   may have leaked, isolate the host and coordinate with the independent
   recovery holders. Locking owner access persists across service restarts.
3. Preserve encrypted state, the matching site journal, external checkpoints
   and restore evidence. Never reinitialize a suspect ledger as a workaround.
4. Two distinct recovery holders must sign the same key replacement intent.
   Stop the service and use the offline recovery procedure in the runbook.
   Distribute the newly verified public policy and restart enrolled listeners
   with new pins. Rehearse backup and recovery again under the new epoch.
5. If a release journal, archive or action is incomplete, reconcile it against
   external evidence before another attempt. A service outage or an ambiguous
   result does not prove an operation failed.

## Browser acceptance

With a fresh four-node default-port network, create a recent test transfer via
`node scripts/live-proof.mjs`. Use Python Playwright and Chromium. Supply the
trusted local genesis file and its digest. Keep the network running for the test.

```sh
python3 services/control-plane/console-e2e.py --disposable \
  --genesis "$DEVNET/node0/config/genesis.json" --pin "$TALVA_GENESIS"
```

The test creates its own temporary development owner, seal, signing groups and
eight site listeners. It automates a limited sequence of disposable approvals.
It does not consume the operator's real control state. From WSL2 use
`--browser-python /mnt/c/Python313/python.exe` when Playwright is installed
there. Optional `--labs` and `--digest` exercise historical views. Optional
`--capture` saves private screenshots of the disposable environment.

Independent audits, hardware custody, external monitoring, off-host recovery,
real operator deployment and production authorization remain outside this run.
