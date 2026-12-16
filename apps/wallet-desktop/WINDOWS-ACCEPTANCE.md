# Windows wallet release acceptance

Run this on a clean supported Windows 11 x64 desktop with a disposable TALVA
devnet. Use no production endpoint, wallet or keys. Record the artifact SHA-256,
source commit and Windows build. The Windows automated check only loads WPF,
checks form wiring, compiles the native executable and exercises noninteractive
tests.

1. Extract the archive into a directory whose name contains a space and run the
   launcher. Create vault A under a private directory, including a Unicode
   filename. Enter the passphrase only in native dialogs; verify masking and no
   secret in command-line arguments, logs, result panel or clipboard.
2. Cancel creation, unlock and approval separately; compare contents and ledger
   before and after. Try a wrong passphrase and a changed backup. Confirm
   rejection and that no valid vault is overwritten. Backup A and restore into a
   clean directory; compare exact receive addresses, and decode the receive QR
   independently.
3. Create and register vault B. Enter the wrong genesis and verify rejection.
   Restore the correct genesis, send exactly 0.123 TLV from restored A to B, and
   compare the recipient delta and a confirmed receipt. Confirm displayed
   sender, recipient, amount, nonce, fee ceiling, network and genesis before
   signing. Pick No and verify no transfer; repeat and explicitly choose Yes to
   exercise the positive path.
4. Delegate, claim and undelegate. Record the account's release timestamp and
   test early withdrawal rejection without waiting. The stock devnet uses
   21 days of consensus time after undelegation; another undelegation resets
   the release timestamp. Revisit mature withdrawal separately when the same
   disposable ledger reaches the recorded timestamp. Do not shorten the stock
   chain policy or count fast-forwarded fixtures as Windows evidence. Verify
   history and receipts against another node in the same disposable devnet.
5. While an action is pending, confirm the interface stays responsive and cannot
   start a second signing action. After an interrupted RPC submit, resolve its
   printed transaction ID before retrying.
6. Record any unsupported or untested Windows feature as such. Do not use real
   money or present this ZIP as a trusted public installation. Publisher
   signing, installer/updater verification and an independent security review are
   separate release gates.

Asset Studio, token and NFT transaction signing, private transfers, active
bridges, general dApp signing and live market settlement are not enabled in this
wallet. None may silently fall back to another mode or key suite.
