"""Offline POSIX-terminal integration for the actual wallet drill entry point."""
import errno
import os
from pathlib import Path
import pty
import secrets
import select
import subprocess
import sys
import tempfile
import time
import unittest
import json

APP = Path(__file__).resolve().parents[1]
WALLET = APP / ".build" / "talva-wallet"
DRILL = [sys.executable, str(APP / "recovery_drill.py")]


class RecoveryDrillTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.vault, self.backup = self.root / "origin", self.root / "backup"
        self.env = dict(os.environ, TMPDIR=str(self.root))
        self.original, self.archive, self.temporary_pass, self.wrong = [
            secrets.token_hex(24).encode() for _ in range(4)
        ]
        native = [str(WALLET)]
        self.address = self.run_terminal(native + ["create", self.vault], self.new(self.original))[0].splitlines()[1].decode()
        self.run_terminal(native + ["backup", self.vault, self.backup],
                          self.new(self.archive) + [(b"Original passphrase: ", self.original)])
        self.backup_before = self.backup.read_bytes()

    @staticmethod
    def new(password):
        return [(b"New passphrase: ", password), (b"Repeat passphrase: ", password)]

    def run_terminal(self, argv, prompts=(), code=0):
        master, slave = pty.openpty()
        process = subprocess.Popen(argv, stdin=slave, stderr=slave, stdout=subprocess.PIPE, env=self.env)
        os.close(slave)
        terminal = bytearray()
        try:
            consumed = 0
            for prompt, password in prompts:
                deadline = time.monotonic() + 10
                while prompt not in terminal[consumed:]:
                    self.assertTrue(select.select([master], [], [], max(0, deadline - time.monotonic()))[0],
                                    "native prompt timed out")
                    terminal.extend(os.read(master, 16384))
                consumed = terminal.index(prompt, consumed) + len(prompt)
                os.write(master, password + b"\n")
            stdout, _ = process.communicate(timeout=10)
            while select.select([master], [], [], 0)[0]:
                try:
                    more = os.read(master, 16384)
                except OSError as exc:
                    if exc.errno == errno.EIO:
                        break
                    raise
                if not more:
                    break
                terminal.extend(more)
            for secret in (self.original, self.archive, self.temporary_pass, self.wrong):
                self.assertNotIn(secret, terminal)
                self.assertNotIn(secret, stdout)
            self.assertEqual(process.returncode, code, terminal.decode(errors="replace"))
            return stdout, bytes(terminal)
        finally:
            if process.poll() is None:
                process.kill()
                process.communicate()
            os.close(master)

    def drill(self, address=None, password=None, code=0, reopen=True):
        args = DRILL + ["--devnet-only", self.backup, address or self.address]
        steps = self.new(self.temporary_pass) + [(b"Original passphrase: ", password or self.archive)]
        if reopen:
            steps += [(b"Passphrase: ", self.temporary_pass)]
        result = self.run_terminal(args, steps, code=code)
        self.assertEqual(list(self.root.glob("talva-recovery-drill-*")), [])
        self.assertEqual(self.backup.read_bytes(), self.backup_before)
        return result

    def test_recovers_and_reopens_without_leaking_identity_or_changing_backup(self):
        output, _ = self.drill()
        self.assertNotIn(self.address.encode(), output)
        result = json.loads(output)
        self.assertEqual(result["result"], "pass")
        self.assertFalse(result["network_verified"])
        self.assertFalse(result["signed_or_broadcast"])

    def test_mismatched_identity_and_wrong_password_do_not_pass(self):
        different = self.address[:-1] + ("0" if self.address[-1] != "0" else "1")
        out, terminal = self.drill(address=different, code=1, reopen=False)
        self.assertEqual(out, b"")
        self.assertIn(b"does not match", terminal)
        out, terminal = self.drill(password=self.wrong, code=1, reopen=False)
        self.assertEqual(out, b"")
        self.assertIn(b"rejected", terminal)

    def test_requires_explicit_disposable_only_confirmation(self):
        out, terminal = self.run_terminal(DRILL + [self.backup, self.address], code=2)
        self.assertEqual(out, b"")
        self.assertIn(b"--devnet-only confirmation", terminal)


if __name__ == "__main__":
    unittest.main()
