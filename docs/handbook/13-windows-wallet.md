# 13 — Native Windows wallet

Use a fresh Talva **devnet** vault and disposable TLV. Build the native signer and WPF launcher
from the [current checkout](../../apps/wallet-desktop/README.md) or use a matching Talva artifact.
Old vaults and packages require the software that created them.
The WPF dashboard is local; the native vault and review dialog are separate.
The portable package is not a signed installer or a public wallet. The native
[source and launcher](../../apps/wallet-desktop/README.md) are in the main checkout; no separate branch is required.

## Archived build only

The following download and hashes refer to the pre-Talva development network.
Do not use this package with Talva. For current builds see the
[Windows workflow](../../.github/workflows/windows-wallet.yml) and [first use](#first-use).

| Item | Reference |
|---|---|
| Exact tested source | [b1035737](https://github.com/deepdrogo/neuron/commit/b1035737f1fa9ff2085aa900aaec3228d405892e) |
| Build and automated tests | [Windows Actions](https://github.com/deepdrogo/neuron/actions/runs/49082794545) · [Linux Actions](https://github.com/deepdrogo/neuron/actions/runs/49082794540) |
| Private portable x64 ZIP and checksum | [GitHub Releases](https://github.com/deepdrogo/neuron/releases/tag/windows-wallet-devnet-b1035737), requires repo access. This copy is retained independently of the temporary Actions artifact. |
| Full test procedure | [Windows acceptance](../../apps/wallet-desktop/WINDOWS-ACCEPTANCE.md) |
| Source and recovery procedures | [Windows source guide](https://github.com/deepdrogo/neuron/blob/b1035737f1fa9ff2085aa900aaec3228d405892e/apps/wallet-desktop/README.md) · [Recovery drill](https://github.com/deepdrogo/neuron/blob/b1035737f1fa9ff2085aa900aaec3228d405892e/apps/wallet-desktop/RECOVERY-DRILL.md) |

Use Windows 11 x64 for the manual checklist, PowerShell 7 x64 and the needed
MSVC x64 runtime. Download the ZIP and its `.sha256` sidecar together from private GitHub Releases.
Put both in the same directory and compare the ZIP SHA-256 to the sidecar before extracting:

```powershell
$zip = 'Neuron-Wallet-Windows-x64-Devnet.zip'
$expected = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
$actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash
if ($expected -notmatch '^[0-9a-fA-F]{64}$' -or $actual -ne $expected) {
  throw 'Wallet ZIP checksum mismatch'
}
Expand-Archive -LiteralPath $zip -DestinationPath '.\NEURON Wallet Devnet'
```

If using the original Actions download, first extract its outer wrapper; the outer digest is a different value. The wallet ZIP checksum does not
turn an unsigned ZIP into a publisher-signed application. Inspect BUILD.txt
for the exact commit; keep the matched archive and checksum together. Retain
them in approved private storage for a test expected to outlast the artifact.
For rebuilds use the [pinned Windows workflow](https://github.com/deepdrogo/neuron/blob/b1035737f1fa9ff2085aa900aaec3228d405892e/.github/workflows/windows-wallet.yml)
and source setup. Do not assume an unpinned rerun builds the same version.

## First use

1. Start a disposable Linux/WSL devnet using the [first-run guide](01-start.md).
   Establish its application genesis independently on the trusted host. The
   Windows wallet expects a numeric loopback endpoint (default
   `http://127.0.0.1:18545`). Do not open a public interface to fix a local
   connection problem.
2. In the extracted folder open `apps\wallet-desktop\Launch-Wallet.cmd`.
   Enter the independently obtained expected genesis and check network status.
   Do not copy an offered fingerprint from an unknown endpoint.
3. Select **Create vault** and use a fresh local file and passphrase in the
   native dialog. Then back up the vault and restore a test copy in a separate
   directory. Verify the same address and compare the receive QR independently.
4. Create a second disposable vault. Review sender, recipient, amount, fee
   ceiling, network and genesis inside the native confirmation. In the clean
   acceptance exercise, cancel first and check unchanged ledger state, then
   authorize an exact 0.123 TLV transfer. Compare the recipient delta and a
   confirmed receipt. If the submit status is uncertain, look up the existing
   transaction ID; do not treat the timeout as permission to resend.
5. Test delegation, rewards and undelegation. Withdrawal remains locked until
   consensus time satisfies unbonding. The stock lock is 21 days; a subsequent
   undelegation renews the pending lock. Do not use a new genesis to simulate
   preserving old stake. Document maturity only after the same network state
   and history survive stop/resume and the post-maturity withdrawal is observed.

## Which functions are in the build?

| Area | Included controls |
|---|---|
| Network | Network status, validators |
| Custody | Create vault, back up vault, recover vault |
| Receive | Receive TLV, receive QR code |
| Accounts | Balance and account, register account |
| Native transfers | Send TLV, transaction history, check receipt |
| Staking | Delegate TLV, undelegate TLV, claim rewards, withdraw stake |

The archived build's CI loaded WPF, checked all 16 forms, tested the native binary and validated the
extracted archive. It did not operate the GUI's approval dialogs or confirm a
Windows GUI transfer, matured withdrawal, or installer experience. Unsupported:
token/NFT signing, shielded transfers, active bridges, arbitrary dApp signing,
live market settlement and production update/installer trust. Do not work around
those boundaries by sending to an unverified contract or exposing signing keys.

See [the screenshot gallery](../screenshots/README.md) for UI evidence and
[release gates](../operations/launch.md) for the wider review.
