# Talva site directory

For the six public information domains and their distinct guides, see
[the public build](../../apps/public-web/README.md). The eight interactive
previews below are a separate, loopback-only development environment.

Run `npm run sites:dev` or `make sites-dev` with Node 24.24.0. Each product gets a
separate HTTP origin, root document and route allowlist. The addresses in the
second column are proposed names only. These commands neither register them nor
change DNS. Open the loopback links in the third column.

| Product | Proposed domain | Local preview | Scope |
|---|---|---|---|
| Talva Network | `talva.network` | [4173](http://127.0.0.1:4173/) | TLV, staking, economics, developers and read-only status |
| TalvaScan | `talvascan.org` | [4174](http://127.0.0.1:4174/) | Read-only blocks, transactions, accounts, contracts and validators |
| Talva Wallet | `talvawallet.network` | [4175](http://127.0.0.1:4175/) | Desktop and Chrome setup guides. Signing stays in the native app |
| Talva Market | `talvamarket.network` | [4176](http://127.0.0.1:4176/) | TLV/TTUSD paper market with a disposable session |
| Talva Docs | `talvadocs.network` | [4177](http://127.0.0.1:4177/) | Searchable guides, including [SDK setup](http://127.0.0.1:4177/#sdk) |
| Talva Pay | `talvapay.network` | [4178](http://127.0.0.1:4178/) | Merchant integration and sponsorship guidance |
| Asset Studio | `talvastudio.network` | [4179](http://127.0.0.1:4179/) | Prepare requests for offline review |
| Talva Pass | `talvapass.network` | [4180](http://127.0.0.1:4180/) | Preview only until the operator runs the [separate Pass rehearsal](../../apps/site/talva-pass/README.md) |

## Run sites separately

Start any subset in one process or launch the commands in different terminals.
Keep the same base port in each terminal so links resolve. For example, run
`npm run sites:dev -- network` in one terminal and `npm run sites:dev -- scan`
in another. The other keys are `wallet`, `market`, `docs`, `pay`, `studio`, `pass`.
Links to sites you chose not to start will be offline.

Set `TALVA_SITES_PORT` to move the group of eight consecutive ports. The launcher
exits on a bind error. Stop it with Ctrl+C. The original single-port
`make site-dev` mode uses 4173 by default, so stop that process before using
the default split configuration.

[Site definitions](../../apps/site/sites.mjs) keep domains separate from
runtime navigation. The browser follows loopback links and requests data from its
current origin. TalvaScan reads from the restricted [adapter](../../apps/site/server.mjs).
For connected views run a [new local devnet](devnet.md) and verify its genesis.
Disconnected views must not imply live balances. The market cannot submit chain
transactions. The gateway has no owner routes, unrestricted RPC or signing API.
Keep the control plane, signer and raw node services private.

## Release boundary

Ports separate browser origins, but cookies on a host can span ports. Run only
trusted local processes and use disposable test state. Before any separate
public release verify registration, DNS, TLS and exact origins for each product.
Review all API allowlists and session boundaries, verify the wallet distribution
channel, and satisfy the [launch gates](launch.md). Do not expose this dev server.

## Checks

Run `node --test apps/site/sites.test.mjs` for cross-site routing and API scope.
With Playwright and Chromium installed run `python3 apps/site/sites_browser_test.py`
for desktop and mobile navigation. These checks require no online network, keys or accounts.
