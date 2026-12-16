#!/usr/bin/env python3
"""Offline backup identity drill for disposable TALVA devnet vaults."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

WALLET = Path(__file__).resolve().parent / ".build" / "talva-wallet"
ADDRESS = re.compile(r"tlvdev1[0-9a-f]{74}")
ACCOUNT = re.compile(r"[0-9a-f]{64}")


class DrillError(Exception):
    pass


def native_identity(operation, *files):
    # Standard input and error remain the native terminal. No passwords in the
    # command line, environment, Python process or captured standard output.
    command = [str(WALLET), operation, *map(str, files)]
    result = subprocess.run(command, stdout=subprocess.PIPE, check=False)
    if result.returncode != 0:
        raise DrillError("Native wallet rejected the operation.")
    try:
        account, address = result.stdout.decode("ascii").splitlines()
    except (UnicodeError, ValueError) as exc:
        raise DrillError("Native wallet returned an unexpected format.") from exc
    if not ACCOUNT.fullmatch(account) or not ADDRESS.fullmatch(address) or address[7:71] != account:
        raise DrillError("Native wallet returned an invalid devnet identity.")
    return account, address


def drill(backup, expected_address):
    # There is no network client, signing input or broadcast path in this drill.
    # The only file created is a temporary encrypted vault in a private folder.
    with tempfile.TemporaryDirectory(prefix="talva-recovery-drill-") as folder:
        restored = Path(folder) / "restored.vault"
        recovered = native_identity("recover", backup, restored)
        if recovered[1] != expected_address:
            raise DrillError("Restored address does not match the independently recorded address.")
        reopened = native_identity("inspect", restored)
        if reopened != recovered:
            raise DrillError("Reopened vault identity did not match the recovered identity.")
    # Emit success only once cleanup completed. No source path or identity is logged.
    return {
        "result": "pass",
        "scope": "disposable devnet backup unlock, temporary re-encryption and address match",
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "network_verified": False,
        "guardian_policy_verified": False,
        "signed_or_broadcast": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--devnet-only", action="store_true",
                        help="confirm this backup holds no real keys or assets")
    parser.add_argument("--ka", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("backup", type=Path, help="read-only original encrypted backup")
    parser.add_argument("expected_address", help="full devnet address recorded before the drill")
    args = parser.parse_args()
    if not args.devnet_only:
        parser.error("explicit --devnet-only confirmation is required")
    if not ADDRESS.fullmatch(args.expected_address):
        parser.error("a full lowercase tlvdev1 development address is required")
    if not sys.platform.startswith("linux") or not sys.stdin.isatty() or not sys.stderr.isatty():
        parser.error("a native Linux/WSL terminal is required")
    if not WALLET.is_file():
        parser.error("build the native Linux wallet with apps/wallet-desktop/build.sh first")
    if not args.backup.is_file() or args.backup.is_symlink():
        parser.error("a regular non-symlink backup is required")

    # Preserve terminal settings even if a Ctrl+C interrupts the native prompt.
    import termios
    fd = sys.stdin.fileno()
    settings = termios.tcgetattr(fd)
    try:
        print("TALVA  /  DEVNET ONLY  /  Recovery Drill", file=sys.stderr)
        print("Use a fresh temporary passphrase; never enter a real-wallet secret.", file=sys.stderr)
        print(json.dumps(drill(args.backup, args.expected_address)))
    except (DrillError, OSError, KeyboardInterrupt) as exc:
        message = str(exc) if isinstance(exc, DrillError) else "Local operation interrupted or unavailable."
        print(f"Recovery Drill: {message}", file=sys.stderr)
        return 1
    finally:
        termios.tcsetattr(fd, termios.TCSANOW, settings)
    return 0


if __name__ == "__main__":
    sys.exit(main())
