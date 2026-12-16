# Talva static HTTPS origin

Each release includes a matching executable and six generated websites. The
current allowlist includes `/preview.png` for an individual product capture on
each host. This makes 16 files per host, 96 in total. The older 15-file
bundle needs its own older executable. Retain the previous pair for rollback.

This Linux process serves the six informational sites from
[the public build](../../apps/public-web/build.mjs). It has no public API,
administration page, account database, RPC proxy, wallet, seed or signing
authority. Only `GET` and `HEAD` are supported.

## Build and test

From this directory using Go 1.27.5 on Linux, with a fresh output path
outside the checkout supplied by the operator in `PUBLIC`, run the following.

```sh
export CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off
node ../../apps/public-web/build.mjs "${PUBLIC:?set an empty build directory}"
TALVA_TEST_PUBLIC="$PUBLIC" go test -count=1 -v ./...
go vet ./...
go build -trimpath -o web-origin .
```

The server uses only the Go standard library. Node is used to render the
static bundle at build time. Without `TALVA_TEST_PUBLIC`, the bundle test
is skipped. Tests use temporary certificates and an ephemeral loopback port.
Keep binaries outside version control.

## Startup contract

Run as a dedicated unprivileged account with read-only access to the
following paths. Keep deployment and certificate writes under separate
operator control. Configure one systemd socket with `ListenStream=[::]:443`,
`BindIPv6Only=both` and `Accept=no` on a dual-stack host. The matching service
must execute the binary directly, with no arguments. It requires one inherited
TCP listener on port 443 on descriptor 3, `LISTEN_FDS=1` and the matching
`LISTEN_PID`. It does not bind another port.

| Location | Required contents |
| --- | --- |
| `/srv/talva/current/public/<apex>/` | Complete generated sites for talvachain.com, talvascan.com, talvawallet.com, talvapay.com, talvafinance.com and talva.net. Only the named files in [static.go](static.go) are loaded. Each must be a regular file up to 2 MiB. |
| `/srv/talva/tls/<apex>.crt` and `<apex>.key` | PEM certificate chain, leaf first, and matching PEM private key. Each leaf must be within its validity dates and cover both the apex and www. Restrict key reads to the service and authorized administrators. Verify chain trust separately at the edge. |
| `/srv/talva/edge-cidrs.txt` | Operator-approved Cloudflare origin network prefixes, one IPv4 or IPv6 CIDR per line, no comments. Review provenance and updates independently. The parser checks syntax and range constraints only. |
| `/srv/talva/pauses/` | Existing operator-managed directory for optional temporary pauses. The service reads this on demand. |

The binary loads sites, certificates and ranges once. Preflight updates,
atomically switch the release pointer and restart the service to activate.
A failed validation stops startup. Retain an independently verified prior
release for rollback. The host clock must be accurate.

## Request behavior

The listener checks actual TCP peers before TLS. It permits listed networks
and exactly `127.0.0.1` for local checks. Forwarded headers confer no access.
An address range cannot identify a specific Cloudflare account. Configure
edge authentication and network filtering separately. Require strict
certificate validation at the edge and forward the original site name for
both TLS SNI and HTTP Host.

TLS 1.2 or later and HTTP/1.1 are enabled. Unknown SNI has no certificate
fallback. Host mismatch returns 421. A known www path redirects with 308 to
its HTTPS apex. Home and guide aliases redirect to `/` and `/guide/`.
Redirects drop queries. Robots and sitemap files are host-specific.
HTML permits same-origin assets and a SHA-256 hash of that page's JSON-LD.
No HSTS policy is set by this process.

The process limits concurrent accepted connections to 128 and shares a
250-request-per-second budget with a 500-request burst across sites.
Overload can affect every site. Maintain independent edge controls.
The service sets deadlines and a 16 KiB header limit. It has no client
access logs. Startup and listener errors go to stderr.

## Local health counters

For each apex, the process keeps one set of cumulative counters in RAM.
The apex and its www alias share those counters. To inspect exactly one
site from the host, send `GET /_talva_health` with no query string or body.
Use the bare apex for both TLS SNI and HTTP Host. Preserve certificate
verification. The following local example expects the operator's trusted
certificate authority bundle in `ORIGIN_CA`.

```sh
curl --noproxy '*' --fail --silent --show-error \
  --resolve talvachain.com:443:127.0.0.1 --cacert "$ORIGIN_CA" \
  https://talvachain.com/_talva_health
```

The direct TCP peer and local destination must both be `127.0.0.1`.
The server ignores forwarded addresses and Cloudflare identity headers.
Requests from the edge receive the ordinary 404 response, even when a
client claims to be local. A successful read returns only the following
six fields as JSON with `Cache-Control: no-store`. It bypasses the shared
request budget and remains available during planned pauses. Successful
diagnostic reads leave every counter unchanged.

| Field | Meaning |
| --- | --- |
| `since` | Unix seconds at initialization of the in-memory observation window |
| `requests` | Total HTTP requests reaching the site handler after host and SNI validation, including GET, HEAD, other methods, redirects and 404s |
| `blocked` | Responses with status 400, 405 or 429 |
| `limited` | 429 responses already included in blocked |
| `degraded` | 5xx responses other than a recognized maintenance pause |
| `maintenance` | Planned 503 responses during an active temporary pause |

Snapshots are consistent per site. Compare deltas only within a single
window. Restarting the service resets every counter. No source address,
client identifier, URL, request header or body is retained. A blocked
request can reflect a routine mistake. A successful HTTP response cannot
establish that a client received the entire page. The counters exclude
cached responses served by the edge, rejected TCP peers, failed TLS
handshakes and HTTP errors generated before the site handler runs.
Continue checking external reachability and origin availability separately.

Loopback access is a host boundary. Any local process permitted to connect
can read these aggregates. Restrict local access to trusted operators and
monitoring services. Never forward this path through a local proxy or
tunnel or publish these counters in a public page.

## Temporary maintenance

An authorized operator can atomically place `<apex>.until` in the pauses
directory. Its contents must be an unsigned decimal Unix timestamp in
seconds, optionally followed by one LF. A valid file with 1 to 300 seconds
remaining returns 503 and `Retry-After` on recognized paths for that site
and its www alias. Remove it for early recovery. An unreadable, invalid or
expired record has no effect. A future record is evaluated on each request
and can enter the window later. Preserve the directory itself when editing.

Check the apex and www alias, an unaffected site, and recovery after removal
or expiry. Verify CDN behavior separately because edge caches can serve
previous responses. The server sends `no-store` on application errors and
requires revalidation on successful responses. A pause does not alter any
chain state or control any validator.
