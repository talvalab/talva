# TALVA / DEVNET ONLY / Recovery Drill

Use a disposable native wallet backup and a full `tlvdev1…` address recorded
independently before the test, not an address recovered from the same backup.
This check does not need a network, running devnet or browser.

From the repository root in a local Linux or WSL terminal:

```sh
apps/wallet-desktop/build.sh
python3 apps/wallet-desktop/recovery_drill.py --devnet-only /path/to/test.backup tlvdev1...
```

When prompted, choose a new disposable passphrase for the temporary file and
enter the existing **test backup** passphrase. The native wallet handles those
prompts without echoing input. The drill restores into a private temporary
directory, compares with the expected address, then opens the restored vault
in another native wallet process and checks the same identity again. It never
overwrites the input, prompts the browser, signs, broadcasts or uploads. It
removes its temporary encrypted vault on normal completion or handled errors.
An uncatchable interruption can leave the encrypted temporary directory.

A pass means this backup could be decrypted and restored to the expected
account now. The development archive does not contain network genesis or
guardian policy, so the drill does not verify them, current funds, legal
succession, Windows behavior, or future recoverability. Do not use real keys,
passwords or assets.

Run the disposable POSIX terminal regression after building:

```sh
python3 apps/wallet-desktop/tests/recovery_drill.py
```
