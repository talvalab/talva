# Talva Owner Console · isolated development runbook

Separate application and service, **not** a route of the explorer. Requires Node 24.24 with ML-DSA-65, OpenSSL CLI and POSIX file permissions. No password, fallback identity or unsigned login. Before running read [threat model](THREAT-MODEL.md) and [staging scope](../deploy-agent/README.md).

See the [23-view guide](../../docs/handbook/owner-console.md) for the private
inventory, daily operation and incident procedure. Optional integrations have
separate setup guides for [site controls](operations.md), [backup drills](continuity.md),
[website policy counters](edge-signals.md), [staging](staging.md), [chain analytics](analytics.md) and [vesting](vesting.md).

## First run, disposable keys only

Run from the repository root. Use a new private directory outside the checkout, not cloud-synced. Never use a real account, financial data or signer here.

```sh
node --test services/control-plane/*.test.mjs
umask 077
D="$(mktemp -d)/owner"
echo "$D"
node services/control-plane/cli.mjs dev-init "$D" 19443
openssl x509 -in "$D/control/tls.crt" -noout -fingerprint -sha256
# Set this to the exact digest from trusted local devnet initialization, not the HTTP endpoint.
# Obtain both pin formats from the trusted local genesis *file*, not from an RPC:
node services/network-observer/observer.mjs --pins PATH/TO/TRUSTED/node0/config/genesis.json
TALVA_OWNER_GENESIS=TRUSTED_APP_SHA256 TALVA_OWNER_COMET_GENESIS=TRUSTED_COMET_SHA256 \
  node services/control-plane/cli.mjs serve "$D/control" "$D/seal.bin"
```

Use a dedicated browser profile with the exact local certificate verified against that fingerprint. Only open https://127.0.0.1:19443. Never disable certificate checking globally or publish this port. TLS 1.3 here uses a seven-day classical EC development certificate; the independent **authentication proofs** are ML-DSA-65. This is not end-to-end post-quantum transport.

Open another terminal, set D to the path printed above. For each login or operation start:

```sh
node services/control-plane/cli.mjs sign "$D/offline"
```

1. Request a challenge. Copy the complete one-line challenge JSON into the waiting signer. Check the service, network, environment, instance, epoch, origin, action and all parameters independently on the signer. Reject any unrecognized request.
2. Type APPROVE only after review. Paste only the resulting JSON proof (kid and signature) back into the dialog and verify. The challenge expires in 60 seconds. Start over for each protected action.
3. Sign out when finished; stop the service with Ctrl+C. A second login, signed revocation, service restart or five-minute deadline invalidates the session. Emergency lockdown blocks all logins until an offline owner rotation. Sessions use no browser persistence beyond a Secure, HttpOnly, SameSite=Strict host cookie. The CSRF token stays in memory. Closing a tab clears the UI, not the server session.

**Isolation:** dev-init creates fresh, role-distinct ML-DSA-65 keys. The development unlock file is adjacent to those keys, so possession of offline/ is sufficient to sign. This is NOT hardware custody or an actual multi-party ceremony. Run serve under a separate account with access only to control/ and the seal, never offline/. No public API, analytics or frontend build needs any of these files.

## Public-key bootstrap, revocation and recovery

For an external development ceremony, independently generate one dedicated authentication key, three recovery, five company, nine community and five release keys. Verify fingerprints with each holder; do not reuse validator or treasury keys. Construct a public policy with newPolicy in policy.mjs using base64url DER SPKI encoded by toPublic. Record its SHA-256 canonical digest, origin, instance and owner fingerprint on a separate trusted device. Provision an empty private control directory (0700), its own tls.key (0600) and tls.crt, and a separate random 32-byte seal file (0600). Run:

```sh
node services/control-plane/cli.mjs bootstrap CONTROL PUBLIC_POLICY_JSON SEAL_FILE
node services/control-plane/cli.mjs serve CONTROL SEAL_FILE
```

Bootstrap refuses existing state. External signers must implement the domain-separated encoding in policy.mjs; the included sign command is for the disposable layout only.

For a lost authentication key, stop the console first. Retain encrypted evidence, independently verify the last checkpoint and current policy. Generate a fresh ML-DSA-65 key offline. Use recoveryIntent(currentPolicy, replacementPublicKey); two distinct recovery holders each review it and use approve(theirPrivateKey, 'recovery', intent). Deliver only JSON {intent,proofs:[proof1,proof2]} and run within five minutes:

```sh
node services/control-plane/cli.mjs recover CONTROL SEAL_FILE RECOVERY_JSON
```

Install the resulting public policy (same instance, owner replaced, epoch incremented) in the signer out-of-band; verify fingerprints again before restarting. All old sessions, old proofs and approvals from earlier epochs are unusable. An earlier staging canary needs separate historical verification with its pinned historical policy. No remote reset path. Loss of recovery quorum is not recoverable by support.

## Data boundaries and accounting

- Local read-only application RPC at 127.0.0.1:18545 (port override TALVA_OWNER_APP_PORT). Pass the independently recorded application genesis as `TALVA_OWNER_GENESIS`; absent, wrong-genesis, rolled-back or malformed observations never display fee values. Do not derive the expected genesis from the endpoint being checked. The highest accepted observation is enforced for the running service; it is not a durable anti-rollback checkpoint across service restarts. A matching local observation is not a finality proof. Mixed-height secondary reads suppress history reconciliation, validator detail and the watched balance. Lookups send only an explicitly selected public ID. A validator set is not proof of signing activity. Pool allocations are **not** spendable balances. The devnet has protocol pools, not identified corporate bank accounts. An observed account is watch-only.
- Network overview and Validators show all configured endpoint pairs, not the whole peer graph or actual signing activity. The built-in inventory tracks the four checked-in development port pairs. Override it at startup with `TALVA_OWNER_NODE_PORTS=18545:26657,18555:26667,18565:26677,18575:26687` (application:Comet RPC, up to eight distinct pairs), or `off` to disable. Hosts and paths are fixed to loopback read-only RPCs; the authenticated UI cannot enter or edit endpoints. Keep the application genesis pin; without the separately recorded `TALVA_OWNER_COMET_GENESIS`, only application observations are accepted and tip freshness is unknown. With both pins, incompatible, unavailable, catching-up and older-than-30-second tips are distinct states. Node requests time out at 1.2 seconds per endpoint and cap each response at 256 KiB. Refresh coalesces node work for simultaneous requests and reuses the latest sample for up to 1.5 seconds. The owner service samples local host resources, configured node pairs and scoped site listeners on startup and about every 30 seconds while running, including while signed out. Account queries and the block history window are excluded from background collection. Read the [monitoring guide](../../docs/handbook/owner-console.md#separate-monitoring-views) for coverage and retention.
- The fleet compares reported application roots and consensus block hashes only at equal heights. Different heights are not treated as a fork or as agreement. Fee metrics and public lookup values are withheld on same-height disagreement or an unhealthy configured primary. If no Comet pin is configured, app-only fee readings remain labeled as unverified primary-local observations. Fees are not combined across validators. An owner session neither reveals information hidden by the chain nor grants wallet, validator, governance or settlement authority.
- The desk displays cumulative company fee allocations, the current protocol fee pool, and an optional watched treasury account as separate TLV figures. They are not added together or labeled withdrawable. Set `TALVA_OWNER_WATCH_ACCOUNT` to a trusted full public account ID for watch-only balance; it confers no ownership, withdrawal ability, or access to private balances. Wrong or missing watched data remains unavailable. The treasury form prepares a review. The private review endpoint verifies a detached quorum and a fresh owner acknowledgement, then records the result without settlement.
- Compare each indexed receipt's floor(fee / 10) against cumulative company fees and its pool. Compare summed fees to all four cumulative splits. Values are integer atlv, not market prices. The absent initial company fee pool denotes zero on this devnet. Local snapshots can race, be incomplete or dishonest. The 64 KiB per-source limit disables oversized index reviews, not an excuse to treat a sample as complete. No finality proof or audited vesting estimate.
- Encrypted state contains public role policy, private source references, business entries, review requests and audit evidence. Amounts are positive decimal integer strings in atlv or minor fiat units (USD/EUR cents, GEL tetri). Net per asset = revenue less expense, reversing corrections exactly once. No fiat conversion, tax, income attribution from watched addresses, duplicate reference, balance overwrite or edit-in-place. Never count a protocol fee twice. Manual references are not documentary proof.
- Treasury requests are inert, not transactions. reviewTransfer accepts the exact proposal after 24 hours with 3/5 company approvals or 7 days with 5/9 community approvals, before day 14. External reviewers sign the respective company/community domain; no signer gets console access. Nothing submits, settles or changes consensus.
- Export and checkpoint downloads are **plaintext** after authenticated delivery. Store only on independently encrypted media. Audit rows contain sequence, prior hash, timestamp, action, result, operation digest and approving key ID where applicable. Not all malformed traffic is logged. A checkpoint signs the pre-operation head. Verify proof with threshold('owner', challenge, [proof], [pinnedOwner], 1), verify its instance/epoch/action, compare auditRoot to the corresponding independently recomputed prefix via auditCheck, and retain it off-host.

## Backup / incident drill

Stop the process, preserve state.enc plus separately encrypted TLS material. Escrow the seal apart from backups. Keep external policy pins and checkpoints independently. Restore to a new isolated private directory; use loadState to authenticate ciphertext and audit linkage, compare the latest independent checkpoint before permitting access. Do not delete a lock until the previous writer is proven stopped. Never serve two copies of the instance. A stale backup alone cannot detect rollback; stop on uncertain freshness. Rotate compromised authorities. The seal holder can rewrite local records; no WORM or external KMS is claimed.

Address forms for watches and treasury recipients require a checksummed public
`tlvdev1` address. The backend stores the decoded ID and an optional watch label.
Keep private data out of ledger references. The emergency lock affects only the
console identity. It does not revoke unrelated signing groups or stop validators.

Production enrollment, hardware custody, a verified light client, proof-backed
live reconciliation, governance execution, disbursement, live beneficiary
vesting and public infrastructure management remain outside this version.

Optional local browser rehearsal (Python Playwright with an installed Chromium): set CHROMIUM to an absolute browser executable path and run `python3 services/control-plane/browser-smoke.py`. Only the generated fixture certificate SPKI is permitted as a test exception; only the disposable login challenge is automatically signed. Checks English-only navigation, theme, authorization, all views, horizontal overflow and logout at 320, 390, 820 and 1280 CSS pixels. Not a physical device test.
