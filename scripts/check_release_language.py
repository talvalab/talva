"""Reject non-English Georgian release copy in shipped surfaces, excluding raw evidence."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
AREAS = ("apps/public-web", "apps/site", "apps/explorer", "apps/market", "apps/owner-console",
         "apps/wallet-extension", "apps/wallet-mobile", "apps/mining-preview", "apps/wallet-desktop", "packages/i18n",
         "packages/ui", "docs", "economics/policy", "services/control-plane", "services/market")
KINDS = {".md", ".mjs", ".js", ".ts", ".html", ".json", ".cpp", ".hpp", ".h",
         ".xaml", ".ps1", ".css", ".svg", ".py"}
SKIP = {".build", ".local", "node_modules", "evidence", "__pycache__"}
# Georgia's legacy and current script blocks; international technical symbols remain allowed.
GEORGIAN = re.compile(r"[\u10a0-\u10ff\u1c90-\u1cbf\u2d00-\u2d2f]")


def main():
    failed = []
    candidates = [ROOT / "README.md"]
    for area in AREAS:
        candidates.extend(p for p in (ROOT / area).rglob("*")
                          if not set(p.relative_to(ROOT).parts) & SKIP)
    for p in candidates:
        relative = p.relative_to(ROOT)
        if GEORGIAN.search(str(relative)):
            failed.append(f"{relative}: non-English release filename")
        if p.is_file() and p.suffix in KINDS:
            for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                if GEORGIAN.search(line):
                    failed.append(f"{relative}:{n}: Georgian release text")
    if failed:
        raise SystemExit("\n".join(failed))
    print("English release text and paths checked. Raw historical evidence is excluded.")


if __name__ == "__main__":
    main()
