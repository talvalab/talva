# Talva Wallet for Windows • development only

The English desktop app is a WPF dashboard with a separate native C++20 vault
and confirmation dialog. It is not a remote web page or a Chrome extension.
No real funds. Only local TALVA devnet is supported. This source checkpoint is
not an Authenticode-signed installer and is not independently audited.

## Open the Windows x64 devnet package

Use only a successful private **Windows wallet devnet package** Actions run on
the exact source commit you expect. Download the artifact, compare its inner ZIP
with the enclosed SHA-256, and extract the entire inner ZIP to a trusted local
folder. Keep Windows security protections enabled. The hash checks file
integrity, not publisher identity. A missing or unsuccessful workflow result
means there is no verified package to install.

Install Microsoft PowerShell 7 x64 in its default location and the appropriate
Microsoft Visual C++ x64 runtime if missing. Double-click
`apps/wallet-desktop/Launch-Wallet.cmd`. The ZIP includes the pinned Node runtime
and native crypto DLL. The command window launches the app but never asks for a
password. Do not enter a real recovery secret. The package contains no node,
validator keys, genesis, balance or bundled account.

Supply a numeric loopback RPC and the genesis hash obtained independently from
your disposable devnet initializer. Create a new vault in a folder private to
your Windows user. Its ACL must already be private; the wallet does not set or
audit your Windows ACL. Use local storage controlled by you, not a shared or
cloud-synced directory. Existing vaults are never overwritten by create, backup
or recover. Close or cancel a native dialog before closing the dashboard.

| Available in the dashboard | Behaviour |
| --- | --- |
| Create, back up, recover | Encrypted vault with a separately chosen backup password; restored identity is checked. |
| Receive address and QR, balance, account | Copy a checksummed development address or inspect its registered account; verify the decoded QR. |
| Register, send TLV | The native signer asks for explicit confirmation of the exact operation before the unlock used to sign. |
| Validators, delegate, undelegate, claim, withdraw | Withdrawal requires the configured unbonding period. |
| History, receipt, network status | Public data from the one configured local RPC, not independently proved chain state. |

A missing receipt does not prove a transfer did not happen. If a transaction ID
was printed, check its receipt before retrying. The native dialogs are not a
Windows secure desktop and are not a defence against compromise of your user
session. The dashboard receives only public results and a signed transaction;
the native process receives the passphrase directly with hidden characters.
No signer is left unlocked.

## Build from a trusted checkout

Use **x64 Visual Studio Developer PowerShell** with the VS C++20 tools, PowerShell
7.2+, Node 24.24.x and matching trusted x64 OpenSSL 3.5.10 headers, library and
DLL. The [OpenSSL release listing](https://www.openssl-library.org/source/) is
the upstream source; the GitHub workflow pins its archive digest.

```powershell
cd apps/wallet-desktop
$env:OPENSSL_ROOT_DIR='C:\Trusted\OpenSSL'
.\build.ps1
npm ci --ignore-scripts
pwsh -NoProfile -STA -File .\desktop.ps1 -SmokeTest
pwsh -NoProfile -STA -File .\desktop.ps1
```

The build copies the required crypto DLL beside the native executable and runs
the native and Node interoperability tests. The WPF smoke checks the 16 forms but
does not click dialogs, verify Windows display behaviour, move devnet funds or
validate the installer/publisher. For manual acceptance, follow
[WINDOWS-ACCEPTANCE.md](WINDOWS-ACCEPTANCE.md). Linux developers can run
`bash build.sh` to also exercise the original POSIX terminal path.

## Operate from the terminal

```text
node wallet.ts help
node wallet.ts status
node wallet.ts create <new-file>
node wallet.ts backup <file> <new-backup-file>
node wallet.ts recover <backup-file> <new-file>
node wallet.ts receive <file>
node wallet.ts qr <file>
node wallet.ts register <file>
node wallet.ts account <file>
node wallet.ts transfer <file> <recipient-tlvdev1-address> 0.123
node wallet.ts validators
node wallet.ts delegate <file> <validator-id> 0.01
node wallet.ts claim <file>
node wallet.ts undelegate <file> <validator-id> 0.01
node wallet.ts withdraw <file>
node wallet.ts history <file>
node wallet.ts receipt <transaction-id>
```

All wallet prompts and transaction reviews are in English. When creating or recovering, choose a **new** destination. Backup and recovery request a fresh destination passphrase twice, then the source passphrase. Confirm that the recovered 64-hex identity and checksummed address match the original before depending on a backup. No escrow, phrase import, password reset or lost-vault bypass. QR uses Unicode white blocks on a **black** terminal, needs sufficient width and optional npm dependency. Verify the decoded address manually.

Run a private devnet per the root instructions. Set `TALVA_RPC` to the loopback endpoint if not using `http://127.0.0.1:18545`. All online operations except status require `TALVA_GENESIS` equal to the 64-character lowercase SHA-256 of the exact trusted local genesis file printed by talvad init. Do not infer trust from the RPC itself. Each transfer requires an existing registered recipient; each registration consumes a finite faucet grant and fees. Review the complete network/genesis, address, amount, raw fees, nonce, contract, expiry and action before typing SIGN. A password is required separately for identity lookup and signing. A decline exits without submitting. A timeout is not a failure proof: look up the printed transaction ID before retrying. Withdrawal can only succeed after the node's unbonding period. History filters the node's bounded receipt map by sender/destination, not ERC-20 logs or a verified complete index.

On Linux only, opt in to a live test with a **fresh disposable local** devnet, the two environment variables above, then `python3 tests/terminal.py --live`. The test generates throwaway vaults, registers two test identities, sends 0.123 TLV from a restored copy, checks the exact increase, delegates, initiates undelegation and reads history. It consumes devnet faucet grants. It does not validate Windows or wait out unbonding.

## Recovery format and boundaries

Talva uses a new account domain and authenticated vault header. Create a fresh
disposable vault for this devnet. Keep earlier backups unchanged and use their
matching wallet version for recovery on the original devnet. Renaming a file or
editing its header cannot migrate an account.

- The 84-byte vault contains an authenticated 8-byte magic/version/network/suite header (hex `544c564401010101`), random 16-byte salt, random 12-byte nonce, 32-byte ciphertext and 16-byte authentication tag. Use the first 36 bytes as AES-256-GCM AAD. Key = OpenSSL scrypt(passphrase UTF-8 bytes, salt, N=131072, r=8, p=1, output=32 bytes). No normalization or trailing newline. Accept 12–256 bytes, use a long unique random passphrase. The plaintext is the 32-byte ML-DSA-65 seed, **not** PKCS#8. Never use test vectors to hold assets.
- For the public interoperability vector, sequential bytes 0 through 31 as the test-only seed produce identity `e305bb42d858e6e2b0d1b6259a8aa7c9891b14fc0ee58423c5738a7ece7ba10c`. See [the transaction format](../../protocol/transaction.md) and [the SDK](../../packages/sdk). Generated backups use independent salt/nonce and are re-read, authenticated and checked against the original identity. No overwrite on failed or repeated writes.
- No cached session. Native byte parsing and confirmation precede decryption. One operation per subprocess; approval expires 30 seconds after password entry, in addition to the chain's height bound. Cancel with Ctrl+C and check terminal echo before further input. The JS driver sees public IDs, intent and a signed envelope, not password, seed or private key. It starts the native CLI and is part of the trusted local installation, not an isolation boundary against same-user malware. Never install untrusted modules or run from an untrusted directory. Explicit cleansing covers selected native buffers, not terminal history, OS paging, crash reports, screen capture, or compromise of the host/parent. No OS-level secure desktop or anti-tamper claim.
- Only direct TLV operations are enabled. Token transfers and all general EVM signing are disabled in the native wallet until asset identity can be checked at the signing boundary. A syntactically correct ERC-20 selector is not proof of contract behavior. The wallet refuses arbitrary signatures, approvals and sponsorship. POSIX vault creation flushes both the file and its parent directory before success. The development SDK's in-memory automated signers are separate test fixtures, never persistent wallet keys.
- Not implemented: authenticated light client, validator lifecycle wizard, consensus or withdrawal-key custody, full token discovery, automatic recovery policy or rotation, chain switching, updater verification, installer signing, release audit or production network. No other networks accepted. The [Chrome wallet](../wallet-extension/README.md) can request a native-reviewed TLV transfer through a foreground, loopback-bound companion. It does not sign in Chrome or obtain the private key. Optional one-time Windows Native Messaging address disclosure is a separate public-only path, never a signing service.
