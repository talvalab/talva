#!/usr/bin/env python3
"""Generate a local dependency inventory. This is not a license/security audit."""
import json
import subprocess
from pathlib import Path
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
streams = subprocess.run(["bash","scripts/go.sh","list","-m","-json","all"],cwd=ROOT,text=True,capture_output=True,check=True).stdout
decoder=json.JSONDecoder()
modules=[]
while streams.strip():
    item,end=decoder.raw_decode(streams.lstrip())
    streams=streams.lstrip()[end:]
    if not item.get("Main"):
        modules.append({k:item[k] for k in ("Path","Version","Sum","GoModSum") if k in item})
npm=json.loads((ROOT/"contracts/package-lock.json").read_text())
output={"format":"TALVA-development-dependencies-v1","utc":datetime.now(timezone.utc).isoformat(),
    "go":sorted(modules,key=lambda item:item["Path"]),
    "npm":[{"path":path,**{k:item[k] for k in ("version","integrity","license","dev") if k in item}} for path,item in sorted(npm.get("packages",{}).items()) if path]}
print(json.dumps(output,indent=2))
