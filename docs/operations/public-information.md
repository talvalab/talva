# Publishing Talva information sites

The [six public domains](../../apps/public-web/README.md) serve static English
information. They share one origin at this stage. Splitting the domains
across independently managed servers can happen without touching chain
identity. The [interactive previews](sites.md), private Owner Console,
wallet signer and development RPC services must stay isolated. Never deploy
the repository as a web root. No public page needs a wallet or owner key.

## Roles and boundaries

| Role | Permitted work |
| --- | --- |
| Website service | Read a fixed set of generated pages, serve TLS, respond to local probes and observe temporary site pauses |
| Website operator | Read the six local status checks and bounded counters, request a five-minute pause of one site or reopen it |
| Infrastructure administrator | Verify the host, update service binaries and TLS material, revoke access, restore the last release |
| DNS administrator | Maintain the six zones, redirects and edge settings |
| Chain operators | Manage their independent signers, protocol and consensus processes outside the website infrastructure |

A server administrator can replace website software and change access.
Treat operating system security, registrar access, cloud provider recovery
and the developer workstation as part of the website trust boundary.
For a permanent deployment, provision a clean, supported operating system,
review every privileged account and key and verify a recovery console
before removing any previous access.

## Prepare and publish a release

1. Check out the reviewed source and record the Git commit. Run the
   [public build and browser checks](../../apps/public-web/README.md).
   Build from a new output directory. Do not copy any credentials, unreviewed
   files, development data, Git history or account details into the bundle.
2. Follow the [origin build contract](../../services/web-origin/README.md).
   Test with the exact generated content. Build the origin and the separate
   `./cmd/site-operator` executable on Linux with Go 1.27.5 and CGO disabled.
   Record and compare SHA-256 checksums at both ends of the transfer.
3. Create an immutable release directory. The web account needs read access
   to published files, TLS material and pause state only. Install the
   [socket](../../services/web-origin/talva-web.socket) and
   [service](../../services/web-origin/talva-web.service) with a dedicated
   unprivileged web account. Change the current-release link atomically.
   Activate the socket and verify each origin through the local TLS probe.
4. Give each host a distinct certificate covering both the apex and www.
   Keep private keys on the origin, outside the served files. Refresh
   the operator's public certificate pins when certificates change.
   Maintain a renewal reminder and test replacement well before expiry.
5. Check each delegated zone and existing records. Preserve mail and
   unrelated records. Configure the proxied apex A record and proxied
   www CNAME targeting the apex. Require HTTPS, TLS 1.2 or later and
   strict origin certificate validation. Do not add an AAAA record
   without confirming that the origin path is reachable. Use only the
   approved [Cloudflare address ranges](https://www.cloudflare.com/ips/).
6. Verify the [origin TLS policy](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)
   and test from outside the infrastructure. Expect 200 for the home page,
   guide, robots, sitemap, CSS and scripts. Expect HTTP to redirect to HTTPS
   and www to resolve to the canonical apex. Compare content to the build.
   Confirm the diagnostic path is unavailable to the public.
7. To revert, switch to the retained verified release, restart the website
   service with the socket active, restore matching operator and certificate
   pins as needed, and recheck all six domains. For a compromised host,
   serve an independent maintenance response at the edge and rotate the
   affected infrastructure credentials from a clean machine.

## Enroll the restricted Windows client

The [desktop operator](../../services/web-origin/owner.md) requires an
approved Windows user, TPM, Python 3.13, Tk and Paramiko. The separate
[device transport](../../scripts/device_ssh.py) uses the Microsoft Platform
Crypto Provider. It does not export a private key. Authorize the SSH public
key only after confirming the SSH host fingerprint through an independent
provider console. Use a unique key for each role. Never reuse an account,
key or recovery mechanism from a wallet or validator.

On a clean enrollment, run `python scripts/device_ssh.py PROFILE --enroll`
with a new private profile outside the checkout. The website profile path
and required username are in the operator guide. Provision a root-controlled
authorized-keys file for that user with SSH restrictions and a forced
`/usr/local/bin/talva-site-operator` command. Disable forwarding, interactive
shells, passwords and environment injection for that account. The operator
needs read access to leaf certificates in `/etc/talva/public/` and write
access only to the pause directory. Use the setgid bit so new pause files
are readable by the web service group. Check permissions as both users.

The TPM provides device binding. Any process permitted to use the same
Windows account may still request signatures. Physical loss, an unlocked
session or malware requires independent revocation. Neither the website
login nor the underlying SSH algorithm is a Talva transaction signature.

## Search and operational checks

Every domain has two indexable canonical pages, a dedicated sitemap,
robots policy, descriptive titles, Open Graph metadata and structured
data. Verify page rendering, distinct content and internal links after
updates. Search engine discovery, crawling, indexing and ranking are
external outcomes. No page claims a live token price or deposit service.

Keep monitoring independent of the origin. Compare public HTTPS behavior,
the origin checks and the edge dashboard. Counts exclude requests stopped
before the origin. A policy rejection can be a harmless client error.
A planned pause affects all visitors of that site. It cannot freeze TLV,
alter balances, stop another operator or change a block.
