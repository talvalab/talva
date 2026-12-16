# Private website policy counts

This opt-in feature counts completed responses rejected by the existing policies of the eight company development sites. A rejection can result from a configuration issue or normal client behavior. The counters alone cannot establish intent, identify a source or confirm an attack. Use the separate site health observations to assess availability.

## Provision a local rehearsal

Use Linux, Node 24.24 and a new, private folder outside the checkout and web roots. In the first terminal, run from the repository root.

```sh
umask 077
E="$(mktemp -d)"
printf '%s\n' "$E"
TALVA_SITE_SIGNALS="$E" node apps/site/sites-dev.mjs
```

The folder must already exist, with an absolute normalized path, effective-user ownership and mode 0700. Keep it separate from the maintenance journal, trust pins, console state, signing material, uploads and other users' data. Reserve it for the signal files only. Start one writer per site in that directory. The combined preview cannot provide separate site observations.

Follow the [Owner Console runbook](README.md) for a fresh disposable owner setup. In another terminal set `E` to the signal directory and `D` to the development owner folder. Use the same absolute signal path, or the path to an equivalent read-only mount visible to the console. The owner reader only opens files for reading.

```sh
TALVA_SITE_SIGNALS="$E" TALVA_OWNER_SITES_PORT=4173 \
  node services/control-plane/cli.mjs serve "$D/control" "$D/seal.bin"
```

Only the authenticated overview reads these summaries. No site route, response header or browser script exposes the files. Omit `TALVA_SITE_SIGNALS` on both processes to disable collection and display. Same-user development testing supplies no OS isolation. For an isolated rehearsal, use separate restricted environments with appropriately mapped file ownership, a read-only console mount and no access from websites to console secrets. Never grant broader file permissions for this feature.

## Interpret the five-minute window

| Count | Observed response |
| --- | --- |
| Host | HTTP 403 for an unaccepted loopback host or port |
| Origin | HTTP 403 for a cross-site request or mismatched paper market POST origin |
| Method | HTTP 405 |
| Size | HTTP 413 or an existing request-target length limit returning HTTP 400 |
| Rate | HTTP 429, including concurrency or capacity limits |

Each completed response contributes at most once. Ordinary 404s, maintenance responses, backend failures, unrelated authorization refusals, successful requests and connections rejected before dispatch are excluded. No packet capture, external network sensor, user identity, address, IP, URL, header value, credential or request body enters the files.

- Each site replaces one mode 0600 file bounded to 4096 bytes. It contains only version, site, a rounded heartbeat and up to 30 ten-second UTC buckets. The window includes the current partial bucket. Each category saturates at one million per bucket.
- Dirty counts are published on the next five-second timer or clean server close. Idle listeners refresh approximately every 30 seconds. A stopped or disconnected writer becomes stale after 90 seconds. A restart reuses unexpired counts. A crash may lose recent increments. Stopped sites leave their last bounded file until restarted or removed by the operator.
- Only fresh observations contribute to totals. Partial coverage means at least one site is fresh and another is missing, stale or invalid. Missing, unsafe, malformed, future-dated and stale snapshots provide no evidence of quiet traffic. Runtime write failures do not change HTTP decisions.
- The snapshots have no cryptographic authentication. A writer or host administrator can change them. Use them for local diagnosis alongside independent evidence. No automated enforcement, identity attribution or public monitoring is provided.

The scoped tests use temporary local folders and disposable loopback listeners.

```sh
node --test apps/site/edge-signals.test.mjs
```
