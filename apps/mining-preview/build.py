"""Create a single offline HTML document from the app and the shared Talva models."""
import base64
import hashlib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BRAND = ROOT / "packages/brand"
SHARED = ROOT / "apps/site/split"
OUT = ROOT / ".local/Talva-Mining.html"


def read(src):
    return src.read_text(encoding="utf8")


def enc(data):
    return base64.b64encode(data).decode("ascii")


def svg(src):
    return "data:image/svg+xml;base64," + enc(src.read_bytes())


def build():
    samples = json.dumps(json.loads(read(HERE / "rounds.json")), separators=(",", ":"))
    assert "<" not in samples
    js = "\n".join(read(path) for path in (
        SHARED / "model.mjs", SHARED / "work.mjs", HERE / "graphics.mjs",
        HERE / "chart.mjs", HERE / "app.mjs"))
    js = re.sub(r"(?m)^import .*?$|^export ", "", js).replace("/* @samples */[]", samples)
    style = read(HERE / "style.css").replace("@@FONT@@", "data:font/woff2;base64," + enc((HERE / "geist.woff2").read_bytes()))
    html = read(HERE / "template.html")
    for token, data in dict(
        STYLE=style, SCRIPT=js, HASH=enc(hashlib.sha256(js.encode()).digest()),
        COIN=svg(HERE / "coin.svg"), DARK=svg(BRAND / "talva-lockup-inverse.svg"),
        LIGHT=svg(BRAND / "talva-lockup.svg"), MARK=svg(BRAND / "talva.svg")
    ).items():
        assert html.count("@@" + token + "@@") == 1
        html = html.replace("@@" + token + "@@", data)
    license_text = read(HERE / "Geist-OFL.txt").replace("--", "- -")
    html = html.replace("</html>", "<!--\n" + license_text + "\n-->\n</html>")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(html.encode())
    print(OUT)


if __name__ == "__main__":
    build()
