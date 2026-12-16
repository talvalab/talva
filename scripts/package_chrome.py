#!/usr/bin/env python3
"""Produce a deterministic upload/unpacked archive of exact Chrome runtime files."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "apps" / "wallet-extension"
RUNTIME = (
    "manifest.json", "popup.html", "popup.css", "popup.mjs", "worker.mjs", "auth.mjs",
    "icons/16.png", "icons/32.png", "icons/48.png", "icons/128.png",
)
PERMISSIONS = {"activeTab", "nativeMessaging", "scripting", "storage", "clipboardWrite"}
LOOPBACK_PERMISSION = "http://127.0.0.1/*"


def read_runtime(base, name):
    path = base / name
    if path.resolve() != path.absolute() or not path.is_file():
        raise ValueError("Missing or unsafe runtime asset: " + name)
    data = path.read_bytes()
    if not 0 < len(data) <= 500_000:
        raise ValueError("Unexpected runtime asset size: " + name)
    return data


def validate(entries):
    manifest = json.loads(entries["manifest.json"])
    if manifest["manifest_version"] != 3 or not re.fullmatch("[0-9]+(?:[.][0-9]+){1,3}", manifest["version"]):
        raise ValueError("Expected numbered Manifest V3")
    if set(manifest.get("permissions", ())) - PERMISSIONS:
        raise ValueError("Unexpected permission")
    for key in ("host_permissions", "optional_host_permissions"):
        if set(manifest.get(key, ())) - {LOOPBACK_PERMISSION}:
            raise ValueError("Expected numeric loopback-only network permissions")
    for key in ("externally_connectable", "content_scripts", "web_accessible_resources", "optional_permissions"):
        if key in manifest:
            raise ValueError("Unexpected browser surface: " + key)
    if manifest["action"]["default_popup"] != "popup.html" or manifest["background"]["service_worker"] != "worker.mjs":
        raise ValueError("Unexpected browser entry point")
    for size in (16,32,48,128):
        name = f"icons/{size}.png"
        raw = entries[name]
        if manifest["icons"][str(size)] != name or raw[:8] != b"\x89PNG\r\n\x1a\n":
            raise ValueError("Unrecognized icon")
        if raw[12:16] != b"IHDR" or int.from_bytes(raw[16:20],"big") != size or int.from_bytes(raw[20:24],"big") != size:
            raise ValueError("Icon dimensions do not match manifest")
    csp = manifest.get("content_security_policy", {}).get("extension_pages", "")
    directives = {directive.split()[0]: directive.split()[1:]
        for clause in csp.split(";") if (directive := clause.strip())}
    if directives.get("script-src") != ["'self'"] or directives.get("object-src") != ["'none'"] or directives.get("connect-src") != ["http://127.0.0.1:19463"]:
        raise ValueError("Unexpected browser code or network policy")
    # No shipped remote scripts. The review also checks devtools and runtime permissions.
    for name, data in entries.items():
        if name.endswith(".html") and re.search(rb"<(?:script|link|iframe)\b[^>]*(?:src|href)=[\"'](?:https?:)?//", data, re.I):
            raise ValueError("Remote code or asset in packaged page")
    return manifest["version"]


def package(base=EXT):
    entries = {name: read_runtime(base, name) for name in RUNTIME}
    version = validate(entries)
    output = BytesIO()
    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as out:
        for name, data in sorted(entries.items()):
            info = ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = ZIP_DEFLATED
            out.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    return version, output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / ".local" / "chrome")
    parser.add_argument("--check", action="store_true", help="Validate contents and reproducibility without writing files")
    args = parser.parse_args()
    version, data = package()
    if package()[1] != data:
        raise SystemExit("Packaging was not reproducible")
    with ZipFile(BytesIO(data)) as check:
        if set(check.namelist()) != set(RUNTIME) or check.testzip() is not None:
            raise SystemExit("Archive audit failed")
    name = f"Talva-Wallet-Devnet-{version}.zip"
    checksum = sha256(data).hexdigest()
    if not args.check:
        # This directory sits under the same private .local supervisor hierarchy by default.
        args.out.mkdir(parents=True, exist_ok=True, mode=0o700)
        (args.out / name).write_bytes(data)
        (args.out / (name + ".sha256")).write_text(f"{checksum}  {name}\n", encoding="ascii")
    print(f"{name} | {len(data)} bytes | SHA-256 {checksum}")


if __name__ == "__main__":
    import os
    os.umask(0o077)
    try:
        main()
    except (ValueError, KeyError, OSError) as error:
        print(f"Chrome package: {error}", file=sys.stderr)
        raise SystemExit(1)
