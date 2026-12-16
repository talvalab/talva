# Historical screenshot gallery

**[Current Talva app screenshots and desktop and mobile websites](talva/README.md)**

These images predate Talva and retain the names and ticker of the builds shown.
For the current interface, see [TalvaScan](../../apps/site/preview-en.png)
and the [Talva site directory](../operations/sites.md).

Eleven captures from actual development interfaces. No customer, production or
real payment data. These images illustrate workflow and appearance, not a
security audit, public deployment or performance claim.

[Project guide](../TALVA-GUIDE.md) · [Verification](../verification.md) ·
[Windows wallet guide](../handbook/13-windows-wallet.md)

## Windows and Chrome wallets

### Windows dashboard

Actual native Windows WPF application, initial **Network status** form.
No local vault was created and the node was not connected.

![NEURON native Windows devnet wallet dashboard](windows-wallet-devnet.png)

### Windows send form

The native desk application with **Send NRX** selected. Inputs are empty.
No approval dialog was operated; no transaction was signed or submitted.

![Native Windows Send NRX form with empty inputs](windows-wallet-send.png)

### Chrome extension

English pairing screen from the unpacked extension in disposable Chromium.
No native companion was connected; this captures pairing UI, not signing.

![Unpaired Chrome wallet showing the temporary code field](chrome-wallet.png)

## Website and NeuronScan

### Network home, desktop

Desktop site in dark mode. This loopback browser run is intentionally
disconnected from any network node.

![NEURON website in dark mode at desktop width](site-overview.png)

### Network home, phone width

The same loopback site at 390 CSS px in light mode (browser viewport, not an
iOS or Android installation).

![NEURON website at mobile width in light mode](site-mobile.png)

### NeuronScan

Read-only explorer in its **Disconnected** state. It does not manufacture
block heights, balances or network observations.

![NeuronScan explorer with no active RPC connection](explorer.png)

### English guide library

Searchable guides built into the local web app. The larger operator guide
and its source evidence are available here in the repository.

![English developer guide library](guide-library.png)

## Tools and apps

### Asset Studio

Unsigned local issuance plan editor. Nothing is signed or deployed from
this form. Shielded execution and bridging are separate, disabled work.

![Asset Studio showing the public fixed-supply planning form](asset-studio.png)

### NEURON Paper Market

Simulated NRX/NTUSD order book and order ticket. No deposit, withdrawal,
real counterparties, or live settlement.

![Paper Market synthetic order book and spot order form](paper-market.png)

### Neuron Pass

Earlier integrated rehearsal: one disposable devnet guest grant and one
consumed app challenge. Only test identifiers are shown. This was not a
general dApp login or Chrome Wallet authorization.

![Neuron Pass verification screen from the disposable rehearsal](neuron-pass.png)

### Private Owner Console

Earlier integrated rehearsal: a read-only view of four local, configured
validators and the designated fee source. This contains only disposable test
observations; it does not depict production operations or live custody.

![Private Owner Console showing the four-node devnet overview](owner-console.png)

## Capture provenance

| Screens | Provenance | What was checked |
|---|---|---|
| Two native Windows screens | [Successful Windows WPF capture](https://github.com/deepdrogo/neuron/actions/runs/49134747375), sourced from the tested [Windows branch snapshot](https://github.com/deepdrogo/neuron/commit/b1035737f1fa9ff2085aa900aaec3228d405892e) | Real WPF render on a Windows runner; dashboard and unsigned send form only. |
| Seven browser screens | [Successful Chromium capture](https://github.com/deepdrogo/neuron/actions/runs/49134855662) | Rendered browser routes and loaded unpacked extension. No connected native companion, production node or public site. |
| Neuron Pass and Owner Console | [Integrated rehearsal record](../verification.md#web3-and-owner-console-2026-12-12) and [source](https://github.com/deepdrogo/neuron/commit/f75b6e4b4f7d5f69f274e8ad1d5c31b1bb7c4ecb) | Earlier four-validator disposable test data. Not represented as a new transaction or production capture. |

The PNGs are versioned here so the gallery does not depend on expiring build
artifacts. [SHA-256 manifest](SHA256SUMS) covers the committed PNG bytes.
