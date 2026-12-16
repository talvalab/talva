"""Regression tests for verification that accidentally succeeds without testing anything."""
from pathlib import Path
import json
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class RunnerTests(unittest.TestCase):
    def execute(self, *suites):
        with tempfile.TemporaryDirectory() as directory:
            files = []
            for index, source in enumerate(suites):
                path = Path(directory) / f"suite{index}.test.mjs"
                path.write_text("import test from 'node:test'\n" + source, encoding="utf8")
                files.append(str(path))
            return subprocess.run(["node", "scripts/test-suites.mjs", *files], cwd=ROOT,
                                  capture_output=True, text=True, timeout=30)

    def test_fails_closed(self):
        for suite in ["", "test.skip('off',()=>{})", "test.todo('later')",
                      "test('broken',()=>{throw Error('failed')})"]:
            with self.subTest(suite=suite):
                self.assertNotEqual(self.execute("test('good',()=>{})", suite).returncode, 0)
        self.assertNotEqual(self.execute().returncode, 0)

    def test_counts_per_file(self):
        result = self.execute("test('one',()=>{})", "test('two',()=>{})\ntest('three',()=>{})")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sorted(json.loads(result.stdout).values()), [1, 2])


if __name__ == "__main__":
    unittest.main()
