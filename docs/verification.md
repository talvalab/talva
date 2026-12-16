# Talva verification

## Product screenshots and developer documentation · 2026-12-17 Tbilisi

### Public interfaces

- Windows x64, Python 3.13, Node 24.24.0, Playwright Chromium
  160.0.8195.19. Ran `python -B apps/public-web/capture.py` against
  disposable loopback services. Captured six app interfaces. The network
  and explorer were disconnected, the mobile companion was offline, the
  market used a paper book, and no account signed anything. A 100 TLV
  example exceeded the local planner's available rehearsal amount. The
  revised 12 test TLV example displayed 6, 3.6 and 2.4 for the three
  recipients. No transaction or receipt was produced.
- Ran `node apps/public-web/build.mjs` with a new output directory and
  `python -B apps/public-web/check.py` with a capture directory. Both pages
  on every host passed at 320, 375, 390, 768, 920, 1024 and 1440 px. The
  check opened and dismissed the image viewer, decoded the source images,
  checked all six image digests were distinct and reconciled the payout
  amounts. The [gallery](screenshots/talva/README.md) uses browser captures
  from this build. A screenshot records a rendered interface only.
- WSL2 Ubuntu on linux/amd64, Go 1.27.5, `CGO_ENABLED=0`, `GOPROXY=off`,
  `GOTOOLCHAIN=local`, `TALVA_TEST_PUBLIC` set to that generated directory.
  In `services/web-origin`, `go test -count=1 -v ./...` passed ten server
  and four operator tests. `go vet ./...` and the trimmed build passed.
  A trailing carriage return in a shell command affected the first digest
  report. A separate SHA-256 check verified the executable.
- Deployed the matched static HTTPS server and 96 files together.
  Confirmed the previous release before switching, then checked all 96
  responses through pinned local TLS. At 21:24 UTC on 16 December, all 96
  public responses matched the source bytes, HTTP and www redirects passed
  on all six domains, and six external requests for private counters returned
  404. Live Chromium opened both routes for every host, checked the repository
  links and screenshot controls, cycled through all 18 cases at mobile width
  and selected the light theme. This was one external vantage point.

### Documentation checks

- Windows x64, Node 24.24.0. `node packages/sdk/test.ts` passed. A one-off
  `node --input-type=module -` harness exercised the two JavaScript snippets
  from the [client chapter](handbook/21-build-a-client.md) with mocked fetch
  and a synthetic genesis file. Checked four GETs, the amount round trip,
  response shape and refusals for altered genesis data, inconsistent RPC
  identity and an unexpected validator count. No live RPC or Bash setup was
  used for this check.
- `node services/payments/offline-cli.mjs demo` returned `signed-unsettled`
  with duplicate recording false. `node --test apps/site/split/model.test.mjs services/payments/merchant.test.mjs`
  passed 11 tests. Three selected cases each passed with
  `node --test --test-name-pattern="exact signed request|edited fields|signed lifecycle" services/payments/signed-invoice.test.mjs`
  and `node --test --test-name-pattern="native offline body|expired, conflicting|malformed or mismatched" services/payments/offline.test.mjs`.
  The payment tutorial's calculation reproduced 6 + 3.6 + 2.4 = 12.
  Changing the final percentage to 19 rejected the 99% total. These tests
  used synthetic inputs. They provide no settlement evidence.
- Python 3.13 inspected 256 local links and image references across the
  repository and documentation landing pages, three new chapters, both
  screenshot indexes and the public web README. All targets resolved with
  exact filename case. The two Mermaid diagrams were checked structurally,
  including participant references. Visual rendering in a Markdown viewer
  was not part of that check.

## Public website examples · 2026-12-16 UTC

- On Windows AMD64 with Node 24.24.0, Python 3.13 and Chromium
  160.0.8195.19, ran `python -B apps/public-web/check.py` with the
  optional capture directory. All 12 pages passed at 320, 375, 390, 768,
  920, 1024 and 1440 CSS pixels. Verified 18 example states, keyboard
  selection, split totals, simulated order costs, theme changes and local
  links. Checked the unscripted view separately at 320 px. Command copying
  used a simulated clipboard. No terminal command runs from the website.
- Built an empty output tree with `node apps/public-web/build.mjs`.
  In WSL2 Ubuntu on linux/amd64, Go 1.27.5, set `TALVA_TEST_PUBLIC`
  to the generated directory, `CGO_ENABLED=0`, `GOPROXY=off` and
  `GOTOOLCHAIN=local`. From `services/web-origin` ran
  `go test -count=1 -v ./...` (14 passes including TestPublicBuild)
  and `go vet ./...` (passed).
- Installed all six hosts as one release with the previous executable.
  Verified every file against the build by SHA-256, then checked 90
  pinned local HTTPS responses after the switch. The prior release
  remained available for rollback. On 16 December at 19:54 UTC the same
  90 public HTTPS responses matched the build, the 12 redirect checks
  passed and six external requests for local counters returned 404.
  The migration's temporary static copy and routes were removed.
- Live Chromium checks followed each hero action, switched an example,
  visited its guide and returned, opened and dismissed the mobile menu
  and selected the light theme. All six domains passed. The examples use
  fixed illustrations only. These checks cover one location and provide
  no evidence of search ranking, public consensus, live settlement or
  independent security review.

## Operator timing and release evidence · 2026-12-16

- The operator now stamps its result after the TLS probes. The startup
  regression test covers a counter start time later than the request time
  and a pause that expired during sampling. In WSL2 Ubuntu 24.04.3 with
  Go 1.27.5, from `services/web-origin`, the six generated sites supplied
  through `TALVA_TEST_PUBLIC`, `CGO_ENABLED=0 go test -count=1 ./...`,
  `go vet ./...` and `CGO_ENABLED=1 go test -race -count=1 ./...`
  passed. The ten origin and four operator tests are separate from the
  336 Node tests.
- [Linux development verification](https://github.com/talvalab/talva/actions/runs/49861895765)
  passed after the origin counters were added. The
  [Windows devnet package run](https://github.com/talvalab/talva/actions/runs/49860234594)
  passed on the preceding wallet source. The package is unsigned and
  intended exclusively for development. No production wallet was issued.
- The local resolver subsequently returned addresses for all six domains.
  The same 42 public paths and both redirects per domain passed using
  the default resolver. A later infrastructure replacement used a temporary
  static copy of the same public files at the edge. While such a copy is
  active it does not reflect origin counters, administrative pauses or live
  chain data. It must be removed following origin verification.

## Information website release · 2026-12-16

The six [information domains](../apps/public-web/README.md) were deployed as
static pages on a shared web origin. This release carries no chain RPC,
owner web application, validator, live wallet, deposit endpoint or
transaction signing function. Authentication to the Windows website
operator is separate from the development Owner Console.

- WSL2 Ubuntu 24.04.3 linux/amd64, Go 1.27.5. Ran the build with
  `TALVA_TEST_PUBLIC` pointing at the exact six generated host directories.
  In `services/web-origin`, `CGO_ENABLED=0 go test -count=1 ./...`,
  `go vet ./...` and `CGO_ENABLED=1 go test -race -count=1 ./...` passed.
  Ten origin tests and three operator tests covered the final binaries.
  The uploaded checksums matched the local build. The service ran under
  a dedicated web account. The second release passed a local probe of
  all six hostnames and returned the expected aggregate fields.
- The Cloudflare zone API confirmed six active zones, six proxied apex
  records, six proxied www aliases, strict origin certificate verification,
  HTTPS redirects and a TLS 1.2 minimum. Windows Python 3.13.5 retrieved
  each apex home page, guide, robots file, sitemap, styles, JavaScript
  and diagram over certificate-verified HTTPS. All 42 responses matched
  the generated bytes. All six www redirects and all six HTTP redirects
  pointed to the canonical HTTPS apex. External reads of the private
  counter path returned 404 on every domain. The local resolver initially
  retained five negative answers. Rechecks used public DNS-over-HTTPS
  results with the original hostnames and certificate verification.
- Windows Playwright Chromium loaded all twelve public pages with valid
  canonical URLs and structured data, without browser console errors or
  horizontal page overflow at 1440 CSS pixels. The six-width local test
  below was performed separately. No search ranking or crawler indexing
  was verified.
- Windows Python 3.13.5, Paramiko 5.1.0 and Microsoft Platform Crypto
  Provider. A verified server fingerprint and distinct non-exportable
  device keys were used. `python scripts/site_owner.py --status` returned
  six HTTP 200 observations and the six counter snapshots. The restricted
  website identity accepted public-key authentication only and was limited
  to the fixed website command. A separate infrastructure administrator
  still controls the host. The GUI and pause lifecycle were exercised
  with mocked responses, Go tests and the disposable development sites.
  No live visitor was deliberately put into maintenance for testing.
  These checks cannot certify the host OS, exclude prior administrator
  access, prove an attack, or grant approval to run financial services.
- A first GitHub workflow run failed at checkout against a SHA-256
  repository. Updating the pinned checkout action to 7.0.1 restored
  checkout on both runners. The original local Git history remains
  separate from the new public SHA-256 source tree.

## Public information sites and operator actions · 2026-12-16

- Windows AMD64, Python 3.13.5. `python -B scripts/release_gate.py` returned 2, with all 11 records still unapproved. `python -B -m economics.generate --check` returned 0 for policy rendering only. No production identity, wallet, approval or ledger balance follows from these checks. See the [assessment](operations/mainnet-readiness.md).
- Windows Node 24.24.0, Python 3.13.5, Playwright Chromium 160.0.8195.19. `python apps/public-web/check.py --capture .local/talva-public-2026-12-16` passed for six sites and twelve pages at 1440, 1024, 920, 768, 390 and 320 CSS pixels with local request interception. Coverage includes CSS, navigation, theme, disclosure controls, structured data, robots and sitemaps. This does not establish public indexing or search position.
- WSL2 Ubuntu 24.04.3, Go 1.27.5 linux/amd64, Node 24.24.0. Ran `node apps/public-web/build.mjs "$out/public"` with an empty build directory, then `CGO_ENABLED=0 TALVA_TEST_PUBLIC="$out/public" go test -count=1 ./...` and `go vet ./...` under `services/web-origin`. Seven website and two operator tests passed, including loopback TLS, generated pages, scope, expiry and invalid command rejection. Built both binaries with `go build -trimpath -ldflags="-s -w"`. No financial service is included in either binary.
- Under the same WSL environment, `cd chain && go test ./...` passed with the new module path. One initial `python3 scripts/check.py --report` stopped on a SIGTRAP in a test worker. The separate `node scripts/test-suites.mjs contracts/tests/*.test.mjs` rerun and a full second run of the check passed with 336 Node tests across 54 files and native wallet checks enabled. The cause of the first worker failure was not determined.
- Windows Node 24.24.0, `node --test services/control-plane/operations.test.mjs apps/site/maintenance.test.mjs services/control-plane/incidents.test.mjs services/control-plane/degradation.test.mjs` passed 24 tests. Repeated the private browser procedure below on four fresh co-hosted development validators. At four viewport sizes, the 23-view console supported explicit selection, cancellation and confirmation. A signed 300-second protective pause changed the selected Network website from 200 to 503. Scan and Market remained at 200. A new signed resume returned Network to 200. The scope is a whole development listener. No consensus action, wallet control, targeting of individual visitors or automatic ban is implied.

## Separate owner monitoring views · 2026-12-16

- WSL2 Ubuntu 24.04.3, Node 24.24.0 and Python 3.12.3. `python3 scripts/check.py --report` passed 336 Node tests across 54 files with the native wallet checks enabled. This includes 88 control-plane tests and seven website counter tests. The run covered refusal aggregation and expiry, protected reads over loopback TLS, isolation from ledger changes, restart, stale observations, missing comparisons, sampling gaps, maintenance and bounded history.
- On a disposable local four-node network from `python3 scripts/devnet.py up`, ran `TALVA_GENESIS="$pin" node scripts/live-proof.mjs`. Then ran the following browser check with the generated genesis file and its retained pin, a private capture folder and a previous lab report with a separately retained digest. The lab report supplied historical dashboard data only.

```sh
python3 services/control-plane/console-e2e.py --disposable \
  --pin "$pin" --genesis "$gen" --browser-python /mnt/c/Python313/python.exe \
  --capture "$capture" --labs "$labs" --digest "$digest"
```

Windows Python 3.13.5, Playwright 1.66.0 and Chromium 160.0.8195.19 exercised 23 views at 1440, 390, 820 and 320 CSS pixels. One early Windows browser connection to the WSL listener was refused. The harness now chooses a lower port for the Windows browser relay. Two subsequent runs passed. Checked 5, 15 and 60 minute chart ranges and filters on the final run. A private read without a session returned 403. One local site returned 405 for an unsupported method. The browser showed a session refusal and the Network method count separately. A deliberately absent Docs listener appeared as an active issue, then recovered after startup. The signed Market pause appeared under planned maintenance. Logout, finance and backup checks also passed. The test environment was shut down.

Windows `python apps/site/browser_test.py` and `python apps/site/sites_browser_test.py` passed the general preview and eight scoped sites respectively, including desktop and mobile layouts and both themes.

These were local, controlled observations on one computer. No real incident was inferred. In-memory history resets on restart. The optional website counters are unsigned. No public traffic, upstream availability, independent security audit or deployment was tested. See [monitoring and retention](handbook/owner-console.md#separate-monitoring-views) and [site counter setup](../services/control-plane/edge-signals.md).

## Private Owner Console · 2026-12-16

The [operator guide](handbook/owner-console.md) documents the scope. This run
used fresh disposable development identities, a private TLS service, one local
computer and loopback endpoints. The owner has no wallet or validator signing
surface, live custody, public activation authority or remote command shell.

### Access, maintenance and continuity

Ubuntu 24.04.3 under WSL2, Node 24.24.0, Python 3.12.3 and local OpenSSL CLI.
`node scripts/test-suites.mjs services/control-plane/*.test.mjs apps/site/maintenance.test.mjs`
passed **72 console tests and three site integrations**. The console total
covers analytics (9), backup and recovery (18), signed HTTPS workflows (9),
fleet (4), network (3), site operations (6), owner controls (7), receipt
projections (7), staging (5) and vesting (4).

- Authentication rejected expired, repeated, wrong-role and cross-session
  proofs. Lockdown persisted across a restart. One or duplicated recovery
  signature failed. Two distinct signatures rotated the owner and allowed a
  new session. The old key and old site pin were refused.
- Exercised a 3-of-5 company review and a 5-of-9 community review, advancing
  the test clock by one and seven days. Insufficient, duplicate and incorrect
  signatures were rejected. Approvals were recorded without sending a payment.
  A separate test checked exact integer accounting across a UTC month boundary.
- `node services/control-plane/continuity-cli.mjs --disposable` created a
  snapshot, reopened it separately and preserved subsequent records. Invalid
  metadata, interrupted writes and damaged archives were withheld. Both the
  archive and the restored scratch copy were on the local host.
- Pausing one local listener preserved the neighboring site. Replay, wrong
  signer, corrupted state and stale revisions were rejected. No private owner
  endpoint or signed journal was served by the public listener in this check.
- A fully approved local static status candidate was blocked before the
  backup drill. Replacing its content after challenge issuance failed.
  Restoring the exact candidate permitted one promotion and replay was denied.
  This is a local static artifact. Other preflight flags are operator assertions.

### Browser and network evidence

From WSL2, ran `python3 services/control-plane/console-e2e.py --disposable`
with `--genesis` pointing at the private initializer file, its independently
retained `--pin`, Windows Python 3.13.5 via `--browser-python`, Playwright
1.66.0 and Chromium 160.0.8195.19. Used the generated certificate SPKI only.
`--labs` and `--digest` referred to the separate 252-test historical report.
No actual user account, private wallet or production credential was used.

All 21 views loaded at 320, 390, 820 and 1440 CSS pixels with no horizontal
page overflow or page exceptions. The browser checked four fresh local
nodes, a real development transfer, recent receipts and a block interval
chart. The address form made no challenge request for a bare hex value or
a bad checksum. A valid synthetic public address was enrolled and removed.
The market listener returned 200, 503 and 200 across a signed pause and
resume while the scan listener stayed available. A signed budget, entry,
backup and restore verification succeeded. Logout cleared the rendered
data and approval fields. These were emulated layouts on a computer.

Another isolated four-process observation at height 35 displayed 32 adjacent
blocks and the direct 0.25 TLV transfer. A separate six-transaction run
included two reverts and 387376 atlv of fees. Its receipt window returned
the direct transfer and two failed calls without raw transaction wires.
These results use local RPC evidence. They cannot prove independent finality
or actual validator signing activity. All 98 proposed vesting values matched
the Python reference for the tested leap-day origin. No vesting rights were
activated.

### Post-integration project run

The expanded suite ran on WSL2 with Go 1.27.5, C++20 and OpenSSL 3.5.10
for the native build. An immediate restart initially encountered a loopback
port in TIME_WAIT. The Labs runner now waits up to 70 seconds for the
existing port preflight without terminating any process. The subsequent
`python3 scripts/labs.py --disposable` completed on a new private network
with genesis `fb3e2e35b522ea4dffa70faa44024effed52b774df403c2adf39d4ce3deab9da`.

- Passed **313 Node.js tests in 51 files**, including the 72 console tests
  and three site integrations above. Both Go packages, the native wallet
  checks, economic model, recovery and package checks passed.
- All 20 local scenarios passed, including the explicitly simulated market,
  bridge and delayed clock paths. The mobile balance check ran directly
  in the integrated runner. The benchmark matched 256 receipt observations
  across 64 transfers. Four-node p95 elapsed times were 1269.317 ms
  sequential and 1282.532 ms in parallel groups of four.
- `python3 scripts/verify_labs.py <run> --pin <genesis>` accepted the saved
  report. `python3 scripts/test_labs_report.py <run> --pin <genesis>` rejected
  all 15 inconsistent variants. Use this version of the suite manifest for
  this evidence. Earlier 252-test reports use their original checkout.
- Windows browser checks in `apps/site/sites_browser_test.py`,
  `apps/site/split_browser_test.py` and `apps/site/browser_test.py` still
  passed with the optional maintenance integration. The offline screenshot
  viewer passed all five selections at all four viewport widths.
- The private supervisor stopped cleanly. No public launch or network
  access approval was issued. All 11 launch conditions remain unapproved.

## Twenty local scenarios · 2026-12-16

**Development only.** The review covers selected scenarios. All eleven conditions
in [launch-gates.json](launch-gates.json) remain unapproved. On Windows,
`python scripts/release_gate.py` printed the development refusal and exited 2
as designed. There was no public deployment, real funding, key ceremony or
independent security assessment.

### Automated and native checks

WSL2 Ubuntu 24.04.3 on one Windows host, Go 1.27.5, Python 3.12.3,
Node.js 24.24.0 and C++20 with OpenSSL 3.5.10. Used a private Linux filesystem,
locked dependencies and disposable identities. `python3 scripts/labs.py --disposable`
ran `python3 scripts/check.py --report`. The expanded run passed 252 explicit
Node.js tests across 43 files, including 109 contract tests. The previous run
passed 236 across 41 files before the mobile and SEO suites were added.
Both Go packages passed `bash scripts/go.sh test -count=1 ./...`. Two runner
regression tests, 22 economic model tests, three recovery drills, Chrome package
checks and native backup, parser, ML-DSA, host and terminal checks passed.
A package check cannot establish browser-to-host transport.

### Four validators on one machine

The [rehearsal](handbook/labs.md) used the default loopback ports with new
genesis digest `7aefe579ca27cba1cebfd7fab691ee15af204cefc383c6570a8f0f5e2fad775a`.
The following observations relate to that run.

- `node scripts/live-proof.mjs` sent 0.25 test TLV at height 5, transaction
  `c0305b239b23c60227511ff98a5f655cd007fb9adede237e784d3502050007ad`.
  Four observations matched. Replay and classical signing attempts returned HTTP 400.
  The proof CLI agreed online and from the saved inclusion bundle with 4000/4000
  signed power. It only verifies inclusion for a static set through height 256.
- `python3 apps/wallet-desktop/tests/devnet_pay.py --disposable` exercised a
  cancellation, 0.123 TLV at height 11 and 0.125000000000000001 TLV at height 14.
  Both replays returned 400. The disconnected authorization remained unsettled until
  reconnection. TalvaScan showed matching receipts, blocks and balances.
- `node scripts/work-round.mjs --disposable` and `--status` agreed on 34, 36 and 25
  accepted shares. The single payout distributed 9 test TLV and charged 124014 atlv.
  Setup costs were separate. This is a funded work round with no new issuance.
  During this run `node scripts/mobile-read.mjs <first-recipient>` ran separately
  at height 43. The read-only PWA adapter returned 103.221052631578883097 test TLV,
  matching all four account reads. The runner now includes this step after work.
- `node contracts/finance/demo.mjs --disposable` verified 39 receipts including
  three expected reverts. `node contracts/automation/live.mjs --disposable` verified
  35 including four expected reverts. Five votes reserved 2 TLV with no early
  disbursement. Intent paid two installments and returned 1 TLV upon cancellation.
  The delayed DAO payout used the artificial clock in `node contracts/automation/demo.mjs`.
- `node contracts/demo.mjs` reconciled TTUSD supply at 99000000 base units.
  `node contracts/vaults/demo.mjs` reconciled zero locked after cancellation.
  `node scripts/earn.mjs --disposable` recorded 0.00164990564480002 test TLV
  before the claim fee and rejected early withdrawal. Full 21-day maturity used a
  simulated clock. Market matching and `node contracts/bridge-lab/demo.mjs --simulation`
  used isolated fixtures. No bank, issuer, custody service or other chain participated.
- `node scripts/labs-bench.mjs --disposable` compared 256 receipts across
  four local nodes for 32 sequential and 32 concurrent transfers. The four-node
  p95 times were 1269.357 and 1280.646 ms respectively. This single-machine
  measurement includes client and polling overhead. It cannot predict public TPS.

On WSL2, `python3 scripts/verify_labs.py <folder> --pin <digest>` matched the
20 rows and 17 JSON input hashes. `python3 scripts/test_labs_report.py <folder>
--pin <digest>` rejected all 15 corrupted or incomplete variants and accepted
the restored data. The evidence index is unsigned. The offline report passed
Windows Chromium checks at 320, 390, 768 and 1280 px for all 20 cards, logo,
metrics and no horizontal overflow or external requests.

### Additional platform checks

From `chain` on WSL2, `go test -mod=readonly -count=1 -cover ./cmd/talva-proof`
passed 54 tests including subtests with 85.8% statement coverage. The same
package passed `go test -mod=readonly -race -p 8 -count=1 ./cmd/talva-proof`
and `go vet -mod=readonly ./cmd/talva-proof`. A separate offset 1800 devnet
returned identical reports from four nodes and an offline replay after shutdown.
An incorrect pin was rejected.

Windows, Python 3.13.5, Node 24.24.0, Playwright 1.66.0, Chromium 160.0.8195.19.
`python apps/site/wallet_pay_browser_test.py --disposable` used a separate
loopback rehearsal. After cancellation and review, 12 test TLV settled as 6,
3.6 and 2.4 TLV on four nodes. TalvaScan showed success at height 50 with a
124018 atlv fee for `6fd1825525ec8b6fa02623fa44a659f09afcfb6d7defd6d6a391bf054d009755`.
The signer was a disposable local process. No retail wallet was connected.

- `python scripts/package_chrome.py` produced Talva Wallet Devnet 0.3.1 with
  SHA-256 `92a7df6847a9ed4c621feed963fc486ef99ab937e9bea5d6f4f87f7112c5a955`.
  The default headless shell timed out loading the service worker. Using full
  Playwright Chromium by default resolved it. `python scripts/chrome_browser_smoke.py`
  loaded the extracted archive via `TALVA_CHROME_UNPACKED` in a fresh profile.
  `python apps/wallet-extension/popup_smoke.py` passed the separate fixture
  checks. On WSL2 `python3 apps/wallet-extension/terminal_live.py` exercised a
  new pair of vaults, rejection and an exact 0.123 TLV credit on a fresh devnet.
- End-to-end extension check from WSL2 with a separate local supervisor,
  `TALVA_GENESIS` from that initializer, and Windows full Chromium in a
  temporary profile. Ran `python3 apps/wallet-extension/browser_live.py --disposable
  --browser-python /mnt/c/Python313/python.exe`. The first connection did not
  populate the address. After waiting for the loopback companion to become
  reachable from Windows, the same archive digest paired successfully.
  All five browser requests returned 200. Declining left the recipient unchanged.
  Native approval then credited exactly 0.123 test TLV. The browser and companion
  agreed on `88b22dc7ee50cf66ff600cb8d208d8c03d3ef3bcd30183520e9fa6e199afd78c`.
  This checks the unpacked popup page in Chromium and the local terminal
  companion. Store distribution and real third-party site integration remain untested.
- `python apps/site/split_browser_test.py`, `python apps/site/sites_browser_test.py`
  and `python apps/site/browser_test.py` passed responsive, navigation, explorer,
  calculator, work review and unsigned export checks.
- `python apps/wallet-mobile/browser_test.py --capture` passed three touch layouts
  at 320, 390 and 768 px, offline reload, QR rendering, request validation and
  cache checks. No physical device, store package, mobile signing, Windows
  installer signing or hardware key integration was tested.
- `node scripts/site_preview_seo.mjs --preview` generated eight private previews.
  The [offline browser check](operations/seo.md) passed at 375 and 1360 px
  for all eight. The previews disable indexing. Domain control, search rankings
  and public HTTPS remain unverified.

## Talva Mining offline preview · 2026-12-15

Windows, Python 3.13.5, Playwright 1.66.0 and Chromium 160.0.8195.19.
`python apps/mining-preview/check.py --capture` built a standalone HTML file
and passed with networking disabled at 320, 390, 768, 821, 1024 and 1440 px.
Checked switching rounds and workers, both chart modes, keyboard navigation,
theme selection, reward visibility, the saved worker report, invalid percentages,
allocation JSON totals, saving within the session and positive and negative
calculator scenarios. No HTTP requests or page errors were observed.
Captured three desktop and three mobile views. The comparison image arranges
the three mobile captures side by side. Parsed the standalone token SVG as XML
and checked its rendering in Chromium. The offline ZIP passed an integrity
check, rebuilt byte for byte from the included sources and opened in Chromium.

The [preview](../apps/mining-preview/README.md) reuses the two disposable
devnet records described below and rechecks the included proofs and plan hashes.
Only Worker 01 has a separate report per round. It cannot attest to the original
ledger on its own. It simulates personal split percentages and hypothetical
costs. It performs no mining, transfers, staking, signing or live price lookup.

## Split Pay, work accounting and key rotation · 2026-12-15

Windows with Node.js 24.24.0, Python 3.13.5, Playwright 1.66.0 and Chromium 160.0.8195.19.

- `node --test` on all `*.test.mjs` under `apps/site`, `contracts/tests` and `packages/crypto-policy` passed 94/94. This includes the local EVM fixture, duplicate reservation checks, canonical files, checksum and handle collisions, 840 allocation cases across 2–8 payees, proof substitution, omission and decimal cost boundaries. The fixture tests do not establish ledger behavior.
- `python apps/site/split_browser_test.py` passed at 320, 375, 820 and 1360 px. It exercised both themes, all four split modes, a one-atlv difference, the downloaded unsigned JSON and its hash, limits, duplicate and checksum errors, an incorrect fingerprint, optional report inclusion and the read-only proof preview. For a 6 TLV example, the cost was 0.60 GEL and break-even was 0.10 GEL/TLV. No live price feed.
- `python apps/site/browser_test.py` and `python apps/site/sites_browser_test.py` passed. Both the Wallet and Pay linked to Pay's split page across eight loopback origins. The separate standalone HTML replay passed in offline Chromium at 320, 390 and 1330 px. It reproduced the first work plan hash and all 38 shares saved by the first worker. The replay alone provides no ledger evidence.
- `node packages/crypto-policy/preflight.mjs` checked 13 source markers and an actual 10,900-byte SDK envelope. The current signer rejects version 2. The ML-DSA-87 comparison returned the expected blocked exit code 2. `node --test packages/crypto-policy/rotation.test.mjs` passed 7/7 on Windows and WSL, including two disposable ML-DSA-65 approvals and refusal after sole-authority compromise. This is [an offline migration exercise](architecture/crypto-agility.md). No live algorithm activation, consensus upgrade or post-compromise recovery was tested.

### Evidence on four co-hosted local validators

WSL2 Ubuntu 24.04.3, Go 1.27.5, Node 24.24.0. Ran `go mod verify` and `go build -mod=readonly -p 18 -o .build/talvad ./cmd/talvad` in the unchanged chain at `4650c3a`. Started `python3 scripts/devnet.py up` with fresh disposable state. The runner used the digest from the initializer and the local application API. See the [walkthrough](handbook/split-pay.md) for the commands.

| Check | First run | Single payout fee |
| --- | --- | --- |
| `node contracts/consumer/split.mjs --demo` | 0.6 TLV to three addresses at height 9 | 124,010 atlv |
| `--plan example.json --contract …` | 6.900000000000000002 TLV at height 11 | 124,014 atlv |
| `--round round.json PIN --contract …` | 9 TLV at height 15 | 124,014 atlv |

`node scripts/split-work.mjs` ran `init` with 9 TLV and an 8-bit target, `search` for each recipient with start 0 and 7,500 attempts, then `collect` and `plan`. The 38, 34 and 26 accepted proofs paid 3.489795918367346939, 3.122448979591836735 and 2.387755102040816326 test TLV. The work payout ID was `6d6806c0b07f08684b29362ea20d6a60a417c4a4da5fa7f15a9e980985c1c13a`. The validators agreed on receipts and balances. `--status` and `--status-round` returned matching IDs. The local journal refused a repeated allocation and a changed proof set under the reserved job.

A fresh second network repeated all three checks after adding strict file parsing and worker inclusion verification. Fees and heights matched the table. The same number of attempts produced 30, 32 and 34 accepted shares. All four validator APIs agreed on 2.8125, 3 and 3.1875 TLV for transaction `0960c953e003e342cd8c912184e164b9d756b0c35954df5fa54f911c1f16591c`. `node scripts/split-work.mjs audit round.json PIN w1.json` matched 30/30 original shares. Against a modified copy it identified missing nonce 7108. Both supervisors were stopped.

Registration and first deployment were separately charged. A revert can still cost gas. Fee observations depend on this devnet, payload and execution. The work proof checks run off-chain and settle from a disposable sender's test grant. They do not mint TLV, escrow the budget, prove total attempts or guarantee fair submission, profitability or cross-device replay protection. These are local functional tests with no public deployment, independent audit, sustained performance measurement or production wallet signing.

## Talva Orange · 2026-12-15

Windows, Node 24.24.0, Python 3.13.5, Pillow 10.4.0, Playwright 1.66.0
and Chromium 160.0.8195.19 unless stated otherwise. This change covers
presentation and asset delivery. The earlier network evidence below belongs
to the revisions on which it was collected.

| Check | Observed | Limits |
|---|---|---|
| `python -B packages/brand/draw.py --png` twice, then `python -B packages/brand/check.py` | Matching file hashes across rebuilds for 34 SVGs and seven PNGs. Checked stripes, transparency and color on TLV icons and Chrome launchers. | Raster reproducibility was checked in the same browser build. |
| `node --test apps/site/site.test.mjs apps/site/sites.test.mjs apps/site/talva-pass/api.test.mjs apps/market/market.test.mjs apps/wallet-extension/wallet.test.mjs` | 31 passed, including neutral backgrounds, foreground contrast and explicit public asset routes. | These checks cover selected color pairs. They do not establish full accessibility conformance. |
| `python apps/site/sites_browser_test.py --capture` | Eight isolated origins at 1360 and 375 pixels in both themes. All 32 views decoded their images. Orange actions, link destinations and switching the network logo and preview passed. | Local test servers with disconnected nodes and no public DNS. |
| `python apps/site/browser_test.py --capture`, `python apps/explorer/browser_test.py`, `python apps/market/browser_test.py`, `python apps/site/asset_studio_browser_test.py` | Six site widths, five explorer widths, the 320–1280 px paper market checks and four studio widths passed. Reviewed disconnected [light](../apps/site/preview-en.png) and [dark](../apps/site/preview-dark.png) captures. | Browser fixtures and local CLI requests only. |
| `pwsh -NoProfile -STA -File apps/wallet-desktop/desktop.ps1 -SmokeTest`, `python scripts/package_chrome.py --check`, `python scripts/theme_capture.py .local/preview/captures` | Sixteen dashboard forms, a reproducible Chrome 0.3.1 devnet ZIP and the popup fixtures passed. | No new signed installer, interactive Win32 approval, real wallet or store distribution. |
| WSL Ubuntu, Node 24.24.0, `node --test services/control-plane/*.test.mjs`. Windows Chromium, isolated Owner Console sign-in view at 320, 390, 820 and 1280 px. | 14 server tests passed. Both themes displayed the shield and orange primary control without horizontal overflow. | Browser review stopped at sign-in. No private session or operational data. |

## Talva Network and TLV · 2026-12-15

This is a fresh, local-only development chain. The addresses, vault header, signing
domains, policy fingerprint and chain name changed together. Keep old devnet state,
backups, keys, receipts and private release binaries separate. Create new disposable
keys for `talva-devnet-1`. The numeric EVM chain ID remains 771811. Check the network
name and the independent genesis pin as well as the number.

| Check and platform | Observed | Scope |
|---|---|---|
| WSL2 Ubuntu 24.04.3 x86-64, Go 1.27.5, Node 24.24.0, Python 3.12.3, GCC 13.3, OpenSSL 3.5.10. Installed locked dependencies with `npm ci --ignore-scripts`, ran `python3 scripts/check.py` | 158 Node tests including 56 contract tests, 22 economics tests, Go package tests, native vault, parser, signature interop, three POSIX recovery tests and deterministic Chrome packaging passed. | The POSIX filesystem and owner checks need Linux. The initial native Windows run could not supply the required no-follow and file permission behavior. The issuer toolkit source hash and immutable offsets were rechecked against the renamed Solidity build. |
| Same WSL platform, `go mod verify`, `go vet -mod=readonly ./...`, `go build -mod=readonly -o .build/talvad ./cmd/talvad` in chain, then `python3 scripts/devnet.py up`, `node scripts/live-proof.mjs`, `node contracts/demo.mjs` | Four cohosted processes agreed on a 0.25 TLV transfer at height 5. Replay and classical signature submissions returned HTTP 400. TTUSD mint, transfer, sponsored revert and burn reconciled to 99,000,000 test base units. | One machine with temporary keys. This test establishes no public performance or independent consensus. |
| WSL `python3 scripts/devnet.py resilience` and `python3 scripts/web3-rehearsal.py` | Duplicate signer refused. Three validators progressed, four agreed at height 4 after rejoin. Fixed-supply and collectible limits reverted as expected. | Separate disposable sessions. Browser option off for the Web3 rehearsal. |
| Windows, Node 24.24.0, Python 3.13.5, Playwright 1.66.0, Chromium 160.0.8195.19. `node --test apps/site/sites.test.mjs`, `python apps/site/sites_browser_test.py` | Eight root documents on distinct origins, scoped APIs, explorer deep links and cross-product navigation passed on desktop and mobile. | Disconnected loopback. No domain registration, public DNS, hosting, owner exposure or public chain launch. |
| Windows `python apps/site/browser_test.py`, `python apps/explorer/browser_test.py`, `python apps/site/asset_studio_browser_test.py`, `python apps/market/browser_test.py`, `python apps/wallet-extension/popup_smoke.py` | Both themes, responsive layouts, guide search, explorer fixtures, three offline asset requests, simulated trading and wallet popup passed. The market test respects the existing 300 ms session limit across themes. | Browser fixtures are not ledger evidence. |
| Windows `python -B packages/brand/draw.py`, `python -B packages/brand/check.py`, `python scripts/package_chrome.py --check`, `pwsh -NoProfile -STA -File apps/wallet-desktop/desktop.ps1 -SmokeTest` | 28 reproducible SVGs, Chrome 0.3.0 devnet ZIP and 16 WPF forms. [Current disconnected TalvaScan view](../apps/site/preview-en.png). | No signed installer, installed native messaging or interactive Windows approval verified here. |

The local transfer used application genesis
`538e509c3c447e832b0902efcb78777c491c694eeb882c3b7ed9c8c17d6cb675`
and transaction `dc8f5c5f25139da76a64515564a58dbeb420df5a59b58a8f8ccdebf8a96b9c19`.
These identifiers describe a terminated session. Never reuse them as configuration.

## Historical pre-Talva verification

The remaining records, archived screenshots and original measurement files
describe earlier revisions. Their identifiers and results have been preserved
and do not validate Talva binaries or transactions.

The [original specification](../MASTER_PROMPT.md) is authoritative. See [scope and gaps](requirements.md). Engineering state: a local engineering checkpoint, **not audited, not externally integrated, not publicly deployed, and not approved for real assets**.

## Historical status (2026-12-13)

| Area | Observed | Not established |
|---|---|---|
| Integrated network and Web3 | [Pinned Linux integration](https://github.com/deepdrogo/neuron/actions/runs/49027124407); local four-validator test, public asset templates and collectibles. | Independent operators or finality, public deployment, general browser signing. |
| Native Windows x64 | [Pinned Windows run](https://github.com/deepdrogo/neuron/actions/runs/49082794545) built the native signer, passed noninteractive checks, loaded all 16 WPF forms and verified the extracted ZIP. | Clean Windows interactive signing, finalized transfer through GUI, real-time unbonding, signed installer or updater. |
| Windows visual evidence | [Windows capture job](https://github.com/deepdrogo/neuron/actions/runs/49134747375) rendered the actual WPF dashboard and the empty Send NRX form. No vault, session or devnet was connected. | A form render is not signing, a transfer, a receipt or an end-to-end test. |
| Browser and handbook | Current site, extension and handbook are English-only. [Chromium capture CI](https://github.com/deepdrogo/neuron/actions/runs/49134855662) captured seven browser views. The [gallery](screenshots/README.md) labels disconnected captures separately from historical devnet observations. | Store review, Windows Chrome native messaging and a production browser session. |
| Market, shielded assets, bridges and payments | Paper trading, shielded-policy preflight, offline bridge planning and future merchant rails documentation. | Real trading or settlement, private transfer execution, live bridges, POS or card integration. |

The Windows source, launcher, acceptance checklist and Windows packaging workflow are now in the default checkout. The tested portable artifact above remains attributable to its pinned build.

The checkpoint notes below are historical. In particular, entries describing
bilingual layouts or Windows source-only validation refer to earlier runs, not
to the current product configuration.

## Earlier English handbook check

On Linux, a Python 3 scan of all 25 Markdown files under `docs/` found no
Georgian script in their names or contents. All 100 relative inline link and
image paths resolved on disk. This did not check anchors, external URLs or
browser behavior. References to Georgian layouts below document earlier
runs, not a language option in the current interface.

## Earlier development observations

| Check | Evidence |
|---|---|
| Input retention | 1,716 lines and 98,122 bytes; local and GitHub Git blob hashes match. |
| Four-validator native transfer | Four local validator processes reached height 2 with CometBFT ML-DSA-65 validator keys. Two new PQ accounts registered. A 0.25 NRX transfer finalized at height 6 on the last dependency-locked run and all four node APIs agreed on its receipt and resulting recipient balance. Both an ECDSA-signature attempt and a replay of the finalized envelope returned HTTP 400. [Final run evidence](evidence/native-pq-final.json). |
| EVM / issuer / fee sponsorship | The same final four-node local run deployed the Solidity NTUSD contract and matched the runtime bytecode, performed 2-of-3 issuance, a transfer, a signed partial-fee test, burning and supply reconciliation, and a local invoice/QR + signed webhook. On revert the protocol may charge sponsor NRX for execution; token transfer and reimbursement are atomic within the tested contract. [Integrated run evidence](evidence/final-demo.json). No live token issuer, merchant or production settlement. |
| Single-validator stop / rejoin | Supervisor rejected a second signer using the same data directory, stopped one child, observed advancement with three validators and checked identical finalized block hashes after rejoin. This is not protection against duplicating a raw key on two machines. [Run evidence](evidence/resilience.txt). |
| Opt-in vault | Four Solidity tests covered registered PQ accounts, exact lock/recipient, due time, cancellation, one-time settlement and owner check-in. A four-node run locked 1 test NRX, rejected early release, refunded principal on cancellation and rejected repeat cancellation. Maturity and inactivity were exercised using controlled EVM time, not a live-calendar wait. No automatic send or proof of death. |
| Wallet and staking | Native Linux CLI exercised encrypted creation, backup, recovery, an approved 0.123 NRX transfer, history, delegation and an unbond request on real local nodes. WPF source and browser native-messaging entry points are included; Windows execution and installation were not tested. |
| Explorer and block cache | Public English and Georgian UI, both themes and five widths (320–1,280 px) passed Chromium checks; the separate Owner Console passed at 390 and 1,280 px. The node read adapter observed height 16, four ML-DSA validator keys and real block data. The local cache indexed to 14 with a tip of 15, served paginated results and verified the canonical commit match. [Run evidence](evidence/indexer-live-health.json). This is RPC reconciliation, not an independent light-client verification. |
| Native latency | Eight sequential transfers, including prepare, actual PQ signing and two local node receipts: p50 **1,266 ms**, p95/p99 **1,271 ms**. Small single-host sample; not an SLA, throughput result, independently verified finality or a global comparison. [Raw results](evidence/local-native-latency.json). |
| Owner Console | Seven isolated tests passed: local HTTPS with PQ challenge auth, isolation, anti-reuse checks, encrypted ledger, separate authorization policies and bounded staging checks. No production owner keys, access, approvals or target operations. |
| Economics | 14 deterministic scenarios and 18 Python tests. Illustrative and explicitly independent of real valuation, production policy approval or payout certification. |
| Patched dependencies | CometBFT v0.40.1, Pion DTLS v3.1.14, libp2p v0.52.0, x/net v0.64.0 and gRPC v1.83.2. Final Go binary scan reported no known vulnerabilities; audited package metadata is not a security review. Contracts and wallet npm audit checks also found no known advisories after applying verified fixed versions. [Dependency checks](evidence/dependency-checks.md). |
| Release guard | Local launch gate returns exit 2 and refuses production activation. No launch work on public infrastructure. |

## Outstanding independent checks

- Production security review, full PQ peer transport, independently verified light client, public-testnet ceremony, coordinated upgrade/failover and geographically distributed testing.
- Full Windows installation/updater and native plus browser end-to-end checks on a real supported Windows system.
- Full protocol/economic feature parity and all 22 acceptance steps in a unified run; production identities/allocations, independent signers, attestations and public launch approval.
- Supported public exchange/issuer/third-party wallets, audited on-chain production asset custody, deposit and recovery flows. No claims of partners, compatibility certifications, or approval.

## Earlier Chrome wallet, website, docs and brand checkpoint

- **Chrome wallet:** Manifest V3 developer package with local pairing, receive/copy, local balance and native-confirmed NRX send; key and passphrase stay in the native process. Eight Node tests check origin/MAC, request replay, one-use intent, amount/recipient restrictions, quit/late/tampered approval, and lost or mismatched receipts without re-submission. A fresh four-process Linux devnet confirmed a user-declined request did not change the recipient's balance and a separately approved native send increased it by exactly 0.123 development NRX. That test drives the real companion protocol, not Chrome's extension UI.
- **Browser boundary:** full Chrome for Testing could not open a required process-singleton socket in the cloud environment. Windows Chrome unpacked load, Windows native chooser, enterprise browser policy and store review are not validated. The deterministic ZIP passes archive/manifest, entrypoint, icon, permission and CSP checks. No Chrome Web Store submission was made.
- **Website:** 11 English/Georgian guides, local guide search, ecosystem navigation, and NeuronScan. Five Node tests passed. Chromium reviewed English/light and Georgian/dark across five viewports, including 320 and 1,280 px; focus/menu and disconnected displays were exercised. No live payment was made through the browser checks.
- **Brand:** six product marks in light/dark and artwork variants, four Chrome PNG sizes, brand board and usage guide. Palette, geometry and icon checks passed. Owner Console route stayed private and passed the existing seven tests. Windows desktop artwork was checked as valid XML, not run on Windows.
- **GitHub:** a private source update only. No ownership, visibility, mainnet, launch or Web Store settings changed. Checkout and release still require the security gates documented above.

## Six-feature development checkpoint

- **Safe Send and Split Pay:** 6 EthereumJS contract tests; actual four-process
  disposable NEURON confirmed separate return authority to the fixed cold address,
  early/late rejection, one settlement, a rejected duplicate split recipient,
  exact 0.2/0.3 test NRX credits and matching observations on all four APIs.
  Exact same-height maturity ordering was checked in the VM tests, not in the
  wall-clock supervisor.
- **Spend Pass:** 5 contract tests; actual four-process disposable NEURON released
  0.2 test NRX from 1 NRX escrow, rejected a repeated/over-cap spend and any spend
  after revocation, returned remaining escrow, and matched balances and receipts
  on all four APIs. Fixed UTC calendar days, not a rolling limit.
- **Neuron Pay:** signed invoice and persistent one-to-one order binding tested.
  This pilot verifies a merchant signature and labels local node evidence;
  cannot independently prove finality, auto-pay, or accept a ticker as identity.
- **Recovery Drill:** actual POSIX native create/recover/reopen with successful,
  wrong address and wrong password cases; the captured terminal did not expose
  the passphrase. No signing/broadcast, Windows or guardian policy verification.
- **Independent Mode:** 10 tests, plus a four-process live CLI smoke: approved
  source failover, numeric loopback fallback and rejection for either wrong
  genesis pin. The sources are observations, not independent finality proofs.
- **Owner Console:** authenticated Chromium at 390 and 1280 px on a disposable
  four-node network after a native test transfer showed nonzero accrued fees and
  the company pool separately; external treasury authorization remains inactive.
  Snapshot freshness is checked and recent receipt scans are bounded; unavailable
  reconciliation is not a zero balance. Same-block paged historical reconciliation
  with restart, missing-page and duplicate-page handling remains a production gate.
- **Wallet interrupted send:** 9 automated companion tests, including durable
  transaction ID before submit, a restarted companion with missing and conflicting
  receipts, then matching reconciliation with just one submission. A vault-local
  journal is not an independent receipt proof and does not coordinate cloned vaults.
- **Application clone microbenchmark:** Linux amd64, Go, synthetic state with
  2,000 accounts and 2,000 receipts. Old JSON roundtrip ≈16.996 ms and 8.68 MB/op;
  typed clone ≈1.130 ms and 1.24 MB/op in one run. Canonical serialized byte/root
  parity tested including native/restored EVM log types, and mutable-state
  separation tested. This is not an end-to-end TPS, latency or storage benchmark.
- **Anti-spam:** per-node development HTTP submission token budget and bounded
  concurrent ingress, tested for burst, refill and concurrent admission. This does
  not change block validity and does not cover public P2P, RPC or DDoS prevention.
  Integer fee splitting is tested per receipt (1 + 9 + 19 anrx produces company 1,
  ecosystem 1, burn 1 and rewards 26).

No network activation, production/owner keys, independent audit, actual
real-world company, exchange listing, stablecoin reserve or payout was verified.

### Additional wallet, token and treasury safety

- Native foreground companion approved a 0.123 NRX send and rejected a separate
  send using ephemeral vaults and a simulated browser client against four local
  validators with the updated application build. Actual Windows Chrome is not
  in this check. New test separately models reply loss across restarts.
- Local ingress exercise submitted 48 malformed development envelopes: 32 were
  rejected and 16 throttled, a status read still worked, and a later 0.25 test NRX
  transfer finalized across all four local validators. A replay and a classical
  signature were rejected. This is a functional observation, not an abuse-load
  capacity claim.
- The issuer toolkit previews one fixed test profile and matches an approved
  genesis, predicted deployment address, compiled runtime, metadata and limits.
  On-chain issuer signatures remain a separate threshold. It does not sign,
  deploy, establish independent finality, or verify a real backing reserve.
- The liquidity policy is a read-only plan checker for a project's own test NRX.
  Five tests exercise approved destination, minimum reserve, per-move and daily
  limits, and freshness/tampering protection. There is no reservation, exchange
  interaction, or spend execution.

## Internal security hardening and fee scenario

See [six-track internal review](security/review-2026-12-12.md). Remediation
checks cover POSIX atomic ledger and vault durability, native token signing
disabled at the signer, exact restart receipt matching, native/EVM balance
conservation before mutations, complete fee-bucket reconciliation and tetri
display, index record identity, Explorer inclusion versus receipt, signed
merchant request lifecycle and exact sponsor wire floor. The fee viability model
has four unit tests and does not set consensus parameters. See the
[comparison and break-even assumptions](architecture/fee-competitiveness.md).

On the audit build, one fresh four-process Linux devnet passed the signed native
0.25 NRX transfer, replay/classical rejection, the NTUSD issuer/payment demo with
success and sponsored revert, and the 0.123 NRX native-terminal companion smoke
with cancellation and approval. This uses a simulated browser client, not actual
Chrome or Windows. The conservation guard affects acceptance at the VM boundary;
use a fresh or coordinated development network, never mix versions.

## NEURON Paper Market checkpoint

- This is a **loopback simulator**, not a DEX frontend, public order book, token
  listing, payment service or real venue. Session balances and the fixture's
  order depth are synthetic. No chain node is required to use this route.
- The service test drives the same site routes as the browser: a disposable
  ML-DSA-65 identity authenticates via a one-use local challenge, approves an
  IOC fill, places a resting limit, cancels it and logs out. Network spending,
  vault secrets and automatically signed orders are unavailable.
- Engine tests cover reserve conservation, deterministic 600-action replay,
  price/arrival priority, partial fills, strict input, IOC bounds and self-trade
  rejection. Auth tests cover exact domain, origin, intent, expiration, session,
  wrong wallet and proof integrity. Termination discards the session; no
  multi-party matching, real liquidity or live price feed is present.
- Linux Chromium at 1280 px with the actual foreground disposable signer
  performed login and approved a 2.00 test NRX paper fill; the site then worked
  without horizontal overflow in a 390 px Georgian viewport. Terminal
  confirmation did not use the native desktop or Chrome extension.
- Separate local EthereumJS test harness verified one exact token-for-token OTC
  fill with two fixture tokens and second-leg failure rollback, expiry,
  revocation and replay handling. It is not the browser's settlement backend
  and wasn't tested with real NRX, NTUSD, or on a public network.
- [Market capability matrix](handbook/10-market.md) explicitly separates working
  simulation, later spot instruments and restricted products. Merchant QR,
  terminals and card integration are [future architecture only](architecture/merchant-rails.md).

## Historical Signal Teal visual checkpoint

- Shared light accent #00786E and dark accent #58D8C3 are used on actions,
  selection and focus. Brand marks and packaged icon geometry are unchanged.
  Unit checks verify accent contrast with the background and its foreground
  in both themes (minimum 4.5:1), and black/white mark integrity.
- Linux Chromium covers EN light and KA dark website/Explorer/documentation
  across five viewport widths; market across seven; authenticated Owner Console
  at 390/1280; actual browser paper wallet and simulated order flow at 1280/390.
  These are development screens, not production endpoints.
- The Chrome popup was rendered in Linux Chromium using its actual HTML/CSS/JS
  with isolated simulated extension APIs; packaging was checked separately.
  Neither actual Windows Chrome installation nor WPF execution was tested.
  The Windows preview is not an application screenshot; the source XAML was
  syntax-checked. No real keys, funds, or appearance-only security claims.

## English interface refresh

The public site and guide reader, Explorer, paper trading desk, private Owner
Console, Chrome popup, Windows wallet source, release Markdown and generated
economics disclosure are English-only. The release language check covers
shipped surfaces without changing historical evidence or the economics policy
digest. Browser preferences saved by earlier localized builds do not select
a second language.

- Linux Chromium tested the website and Explorer across desktop and phone
  widths, including a block list from four local validator processes; it
  also checked the paper wallet's separately approved order and cancellation,
  and authenticated private Owner views. Owner screenshots use only temporary
  development keys and test fees.
- The Chrome popup fixture renders the product's shipped HTML, CSS and script
  without a browser extension installation. Native terminal and recovery
  tests ran on Linux. The Windows source passed XML and named-control checks;
  its browser design preview is not a running WPF screenshot.
- These are presentation changes. No production custody, payment, exchange,
  deployment, token or chain policy was enabled by this update.

## Asset Studio (2026-12-12)

- Browser entry point: `CHROMIUM_PATH=/path/to/chromium python3 apps/site/asset_studio_browser_test.py`.
  On Linux, Chromium loaded the English page at 320, 390, 1280 and 1440 px, across
  light and dark themes. Both browser request types reached their actual offline
  CLIs. Duplicate stablecoin authorities were rejected; selecting shielded-only
  for either asset profile invalidated the export and never produced a public request. Browser
  form actions made no network requests.
- Isolated EVM: `node --test contracts/tests/asset-templates.test.mjs`.
  Tests verify exact fixed supply and allocation, transfer and allowance behavior,
  rejected invalid accounts, and the predicted CREATE address. The unit fixture
  provides a test substitute for the NEURON PQ registry. The NTUSD template
  reuses the separately tested issuer artifact, not a new pegged asset.
- Offline bridge CLI: `node --test contracts/tests/bridge-planner.test.mjs`.
  Strict review rejects mismatched pins, unsuitable limits and overlapping
  authorities. Its deterministic example plan and review outputs agree. This
  establishes no live endpoint trust, verified finality, or ability to move funds.
- Shielded verification and wallet support, cross-chain execution, and real-world
  stablecoin reserves or redemption were not implemented or tested.
- Four local Linux validator processes also accepted a fresh public template on
  disposable genesis `ca96e341c338e6b9fd66eb21c894834c0eda146362dd929eeb6c9e12edf98b37`.
  The predicted contract matched the receipt. All four agreed on the runtime
  and receipts: issuance of 9,000,000 base units at height 7
  (`a8efb11f5f7f43115ebf6177040dca7102af38b739f5e6a5dc8755112ca60d22`),
  successful transfer of 1,250,000 base units at height 8
  (`32db1a42c7a802fd5bde66b7762353f434ca024f7f885ac1d605b2b4c2a2b89d`),
  and overspend reverted with zero logs at height 9
  (`7f1f1684f562f0d0fa5276fab7d42c189a74f6fae82f9d7303dac50aae202170`).
  The disposable network was stopped. This was not an external or public network.

## Web3 and Owner Console (2026-12-12)

- Integrated command: `NEURON_WEB3_BROWSER=1 CHROMIUM_PATH=/path/to/chromium CHROMIUM=/path/to/chromium python3 scripts/web3-rehearsal.py`.
  Linux, Chromium and four cohosted disposable validators; independent pins were
  calculated from the initialized genesis file. Shared genesis was
  `0a2a6f6ee8e11a4d32f8a6812ebd0577d88e1520fdf6e806149d880d9028ecd8`.
- Fixed-supply public asset transfer `3711b90ed6b744af826cbd474c2f3a47ac21a3763983d3cbf788d9fbba4ea80a`
  at height 8 moved exactly 1,250,000 base units; an overspend reverted without a
  log. ERC-721 safe transfer `a8b246be9d00e274017156431fd79c2cdb01cea065aed83166e67c20fc609748`
  succeeded at height 17; minting beyond the cap reverted at height 18. Both
  helpers compared matching receipts and runtime across all four nodes.
- The existing NTUSD demo on the same chain ran two-of-three minting, ordinary
  transfer, sponsored payment and signed webhook, plus rollback and burn.
  Successful receipt `7fa1b0352fc04ea71cddac26780e21b52436a16574f0ce8833f83658b43a2c5c`
  charged its test sponsor 158318 anrx. The reverted attempt charged execution
  fees without releasing either token leg. NTUSD is not backed or redeemable.
- Neuron Pass verified `b4860cbad7f94aa2d9c7bed8cd0213b068153970e9de49700d30f8e9c469f955`
  at height 40 from Chromium and an actual disposable ML-DSA-65 terminal
  approval. Terminal rejection preceded the approval, and the reference verifier
  rejected reusing the consumed app challenge. It observed one pinned local
  node, not a light-client or production proof. A separate four-node run
  compared 14 contract receipts plus exact compiled runtime and verified denial
  for other scopes/actions/wallets, revocation, expiry, and ownership transfer.
- The separate authenticated Owner Console observed the same rehearsal network at
  320, 390, 820 and 1280 px with nonzero devnet fees. Fleet test fixtures include
  disagreement at equal heights, skew, wrong identity, stale and unavailable
  endpoints. Public site requests cannot select Owner Console RPC destinations.
  A fleet report is observation of configured nodes, not network discovery,
  finality evidence or permission to spend funds.
- Asset Studio browser tests exercised all three public exports through the
  actual offline CLIs and checked blocked shielded mode. The new static app
  fingerprint tests compare exact bytes, origin and genesis, reject unsupported
  file types, symlinks and oversized bundles, and never host or authorize apps.
- Repository Linux `make test` passed, including 56 isolated contract tests
  and native wallet checks. This is not an external audit. No installed
  Chrome-to-Pass integration, third-party wallet support, ERC-1155,
  shielded proof verifier, active bridge, reserves, independent infrastructure
  or public web hosting was launched or verified.
