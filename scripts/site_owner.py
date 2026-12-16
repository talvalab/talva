"""Private Windows website controls for the preconfigured Talva operator account."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from queue import Empty, Queue
import re
import sys
from threading import Thread
from time import monotonic, sleep

HOSTS = {
    "talvachain.com": "Network", "talvascan.com": "Explorer",
    "talvawallet.com": "Wallet", "talvapay.com": "Pay",
    "talvafinance.com": "Finance", "talva.net": "Developers",
}
LIMIT = 8192
TIMEOUT = 55
COUNTS = ("requests", "blocked", "limited", "degraded", "maintenance")


def require(condition):
    if not condition:
        raise ValueError("Invalid request or response")


def unique(pairs):
    obj = dict(pairs)
    require(len(pairs) == len(obj))
    return obj


def decode(raw):
    require(0 < len(raw) <= LIMIT)
    value = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique)
    require(type(value) is dict)
    return value


def profile():
    path = Path(os.environ["LOCALAPPDATA"]) / "Talva" / "Device" / "sites.json"
    require(path.is_absolute() and path.is_file() and not path.is_symlink())
    with path.open("rb") as file:
        data = decode(file.read(LIMIT + 1))
    require(data["user"] == "talvaops")
    require(type(data["port"]) is int and 0 < data["port"] <= 65535)
    require(re.fullmatch(r"[A-Za-z0-9.:-]{1,253}", data["host"]))
    require(re.fullmatch(r"SHA256:[A-Za-z0-9+/]{43}", data["fingerprint"]))
    require(re.fullmatch(r"Talva-SSH-[0-9a-f]{24}", data["key"]))
    return {k: data[k] for k in ("host", "port", "user", "fingerprint", "key")}


def snapshot(raw):
    data = decode(raw)
    require(set(data) == {"time", "sites"})
    now = data["time"]
    require(type(now) is int and 1_600_000_000 <= now <= 4_102_444_800)
    require(type(data["sites"]) is list and len(data["sites"]) == len(HOSTS))
    rows = {}
    for row in data["sites"]:
        require(type(row) is dict and set(row) - {"stats"} == {"host", "until", "status"})
        host, until, code = row["host"], row["until"], row["status"]
        require(host in HOSTS and host not in rows)
        require(type(until) is int and 0 <= until <= now + 300)
        require(type(code) is int and (code == 0 or 100 <= code <= 599))
        stats = row.get("stats")
        if stats is not None:
            require(type(stats) is dict and set(stats) == {"since", *COUNTS})
            require(type(stats["since"]) is int and 0 < stats["since"] <= now)
            require(all(type(stats[k]) is int and 0 <= stats[k] < 2**64 for k in COUNTS))
            require(stats["limited"] <= stats["blocked"] <= stats["requests"])
            require(stats["blocked"] + stats["degraded"] + stats["maintenance"] <= stats["requests"])
        rows[host] = row
    return {"time": now, "sites": [rows[h] for h in HOSTS]}


def command(action, host, confirmation):
    if action == "status":
        require(host is None and confirmation is None)
        return "status"
    require(action in ("pause", "resume") and host in HOSTS and host == confirmation)
    return action + " " + host


def request(line, deadline):
    from device_ssh import connect
    # Recheck at the SSH boundary even for internal callers.
    require(line == "status" or line in {a + " " + h for h in HOSTS for a in ("pause", "resume")})
    with connect(profile()) as connection:
        with connection.open_session(timeout=8) as channel:
            require(monotonic() < deadline)
            channel.settimeout(8)
            channel.set_combine_stderr(True)
            channel.exec_command(line)
            channel.shutdown_write()
            raw = bytearray()
            while True:
                require(monotonic() < deadline)
                part = channel.recv(2048)
                if not part:
                    break
                raw.extend(part)
                require(len(raw) <= LIMIT)
            while not channel.exit_status_ready():
                require(monotonic() < deadline)
                sleep(.05)
            require(channel.recv_exit_status() == 0)
            return snapshot(raw)


def start(action="status", host=None, confirmation=None):
    line = command(action, host, confirmation)
    queue = Queue(maxsize=1)
    deadline = monotonic() + TIMEOUT

    def run():
        try:
            result = request(line, deadline)
        except Exception:
            result = None
        queue.put(result)

    Thread(target=run, daemon=True).start()
    return queue, deadline


def verified(data, action, host):
    if action == "status":
        return True
    row = next(r for r in data["sites"] if r["host"] == host)
    if action == "pause":
        return row["until"] > data["time"] and row["status"] == 503
    return row["until"] <= data["time"] and row["status"] == 200


def utc(value):
    return datetime.fromtimestamp(value, timezone.utc).strftime("%H:%M:%S UTC")


def count_text(value):
    # Keep the activity table compact. The CLI always returns exact integers.
    return f"{value:,}" if value < 100_000_000 else f"≈{value:.3g}"


def desktop():
    import tkinter as tk
    bg, card, muted, ink = "#101113", "#1c1d20", "#b9bbc2", "#f6f6f7"
    orange, green, red = "#ff893e", "#63dba8", "#ff9994"
    root = tk.Tk()
    root.title("Talva  /  Website operations")
    root.configure(bg=bg, padx=26, pady=22)
    root.columnconfigure(0, weight=1)
    root.resizable(True, False)

    def label(parent, text="", color=ink, size=10, bold=False):
        return tk.Label(parent, text=text, anchor="w", fg=color, bg=parent["bg"],
                        font=("Segoe UI", size, "bold" if bold else "normal"))

    def button(parent, text, callback, primary=False):
        return tk.Button(parent, text=text, command=callback, relief="flat", bd=0, cursor="hand2",
                         bg=orange if primary else "#32343a", fg=bg if primary else ink,
                         activebackground="#ffad71", activeforeground=bg, disabledforeground="#898b90",
                         font=("Segoe UI", 10, "bold"), padx=12, pady=6)

    header = tk.Frame(root, bg=bg)
    header.grid(sticky="ew")
    header.columnconfigure(0, weight=1)
    label(header, "TALVA    /    PRIVATE OPERATOR", orange, 10, True).grid(sticky="w")
    label(header, "Website operations", ink, 22, True).grid(sticky="w")
    refresh = button(header, "Refresh status", lambda: update(), True)
    refresh.grid(column=1, row=0, rowspan=2)
    tabs = tk.Frame(root, bg=bg)
    tabs.grid(sticky="w", pady=(12, 4))
    guide = label(root, "", muted)
    guide.grid(sticky="w", pady=(3, 10))
    pages = tk.Frame(root, bg=bg)
    pages.grid(sticky="ew")
    pages.columnconfigure(0, weight=1)
    table = tk.Frame(pages, bg=bg)
    activity = tk.Frame(pages, bg=bg)

    def show(panel):
        for tab, page in ((controls_tab, table), (activity_tab, activity)):
            if panel is page:
                page.grid(row=0, column=0, sticky="ew")
                tab.configure(bg="#472d1b", fg=orange)
            else:
                page.grid_remove()
                tab.configure(bg="#32343a", fg=ink)
        guide.configure(text=(
            "A pause affects all visitors to one website and its www alias. Validators and funds stay independent."
            if panel is table else
            "Origin totals since restart. Blocked includes rate limits. A refusal alone does not prove an attack."
        ))

    controls_tab = button(tabs, "Site controls", lambda: show(table))
    activity_tab = button(tabs, "Origin activity", lambda: show(activity))
    controls_tab.pack(side="left", padx=(0, 6))
    activity_tab.pack(side="left")
    table.columnconfigure(1, weight=1)
    for i, title in enumerate(("SERVICE", "DOMAIN", "ORIGIN", "PAUSE UNTIL", "CONTROL")):
        label(table, title, muted, 9, True).grid(column=i, row=0, sticky="ew", padx=10, pady=5)
    cells = {}
    for index, (host, title) in enumerate(HOSTS.items(), 1):
        row = []
        for col, (text, width) in enumerate(((title, 12), (host, 19), ("Unchecked", 19), ("—", 15))):
            field = label(table, text, ink if col < 2 else muted, bold=col == 0)
            field.configure(bg=card, width=width, padx=10, pady=15)
            field.grid(column=col, row=index, sticky="nsew", pady=1)
            row.append(field)
        area = tk.Frame(table, bg=card)
        area.grid(column=4, row=index, sticky="nsew", pady=1)
        control = button(area, "Unavailable", None)
        control.configure(width=12, state="disabled")
        control.pack(padx=10, pady=8)
        cells[host] = (*row[2:], control)
    activity.columnconfigure(0, weight=1)
    headings = ("DOMAIN  /  SINCE (UTC)", "REQUESTS", "BLOCKED", "RATE LIMITED", "UNPLANNED 5XX", "MAINTENANCE")
    for i, title in enumerate(headings):
        color = orange if i in (2, 3) else red if i == 4 else muted
        field = label(activity, title, color, 9, True)
        field.configure(anchor="e" if i else "w")
        field.grid(column=i, row=0, sticky="ew", padx=8, pady=5)
    metrics = {}
    for index, host in enumerate(HOSTS, 1):
        fields = []
        for col in range(len(headings)):
            field = label(activity, "", ink, 10, bold=bool(col))
            field.configure(bg=card, width=12 if col else 22, anchor="e" if col else "w",
                            justify="left", padx=8, pady=7)
            field.grid(column=col, row=index, sticky="nsew", pady=1)
            fields.append(field)
        metrics[host] = fields
    label(activity, "Cloudflare can filter or cache traffic before it reaches the origin. "
          "A dash means no data. Use --status for exact counts.", muted, 9).grid(
              column=0, columnspan=len(headings), sticky="w", pady=(10, 0))

    def show_counts(host, stats=None):
        meta, *values = metrics[host]
        stamp = datetime.fromtimestamp(stats["since"], timezone.utc).strftime("%Y-%m-%d %H:%M:%S") if stats else "—"
        meta.configure(text=host + "\n" + stamp)
        for field, key in zip(values, COUNTS):
            value = stats[key] if stats else None
            color = {"blocked": orange, "limited": orange, "degraded": red}.get(key, ink)
            field.configure(text=count_text(value) if value is not None else "—", fg=color if value else muted)

    show(table)
    note = label(root, "", muted)
    note.grid(sticky="ew", pady=(18, 3))
    label(root, "Windows device key   /   talvaops   /   Server time in UTC   /   CDN responses may differ", muted, 9).grid(sticky="w")

    def confirm(action, host):
        verb = "Pause" if action == "pause" else "Reopen"
        dialog = tk.Toplevel(root, bg=bg, padx=22, pady=20)
        dialog.title("Confirm website change")
        dialog.transient(root)
        dialog.resizable(False, False)
        label(dialog, verb + " " + host, ink, 16, True).pack(anchor="w")
        detail = ("The origin will return HTTP 503 to every visitor for 300 seconds."
                  if action == "pause" else "The origin will stop the current pause for this website.")
        label(dialog, detail, muted).pack(anchor="w", pady=10)
        label(dialog, "Retype the exact domain to continue.", ink, bold=True).pack(anchor="w")
        value = tk.StringVar(dialog)
        entry = tk.Entry(dialog, textvariable=value, bg=card, fg=ink, insertbackground=ink,
                         relief="flat", font=("Consolas", 13))
        entry.pack(fill="x", ipady=8, pady=10)
        bar = tk.Frame(dialog, bg=bg)
        bar.pack(fill="x")

        def accept():
            typed = value.get()
            if typed == host:
                dialog.destroy()
                update(action, host, typed)

        submit = button(bar, verb + " website", accept, True)
        submit.configure(state="disabled")
        submit.pack(side="right")
        button(bar, "Cancel", dialog.destroy).pack(side="left")
        value.trace_add("write", lambda *_: submit.configure(state="normal" if value.get() == host else "disabled"))
        dialog.bind("<Escape>", lambda _: dialog.destroy())
        dialog.grab_set()
        entry.focus_set()

    def update(action="status", target=None, typed=None):
        refresh.configure(state="disabled")
        for host in HOSTS:
            show_counts(host)
        for status, until, control in cells.values():
            status.configure(text="Checking…", fg=muted)
            until.configure(text="—")
            control.configure(state="disabled", text="Waiting")
        note.configure(text="Checking the origin with the enrolled Windows device key…", fg=muted)
        queue, deadline = start(action, target, typed)

        def poll():
            try:
                data = queue.get_nowait()
            except Empty:
                if monotonic() < deadline:
                    root.after(120, poll)
                    return
                data = None
            refresh.configure(state="normal")
            if not data:
                for status, _, control in cells.values():
                    status.configure(text="Unknown", fg=red)
                    control.configure(text="Unavailable")
                note.configure(text="Result unknown. Verify the device profile and refresh status before retrying.", fg=red)
                return
            now = data["time"]
            for row in data["sites"]:
                host, code = row["host"], row["status"]
                show_counts(host, row.get("stats"))
                status, until, control = cells[host]
                paused = row["until"] > now
                observed = code == (503 if paused else 200)
                state = ("Paused" if paused else "Online") if observed else "Check"
                status.configure(text=state + ("  ·  " + str(code) if code else "  ·  no reply"),
                                 fg=(orange if paused else green) if observed else red)
                until.configure(text=utc(row["until"]) if paused else "—")
                mode = "resume" if paused else "pause"
                control.configure(text="Reopen" if paused else "Pause 5 min", state="normal",
                                  command=lambda a=mode, h=host: confirm(a, h))
            ok = verified(data, action, target)
            text = "Snapshot at " + utc(now)
            if action != "status":
                text += "   /   " + target + (" updated" if ok else " change unconfirmed. Refresh before retrying.")
            note.configure(text=text, fg=muted if ok else red)

        root.after(100, poll)

    root.after(50, update)
    root.mainloop()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--status", action="store_true", help="Print a verified six-site snapshot as JSON")
    options.add_argument("--pause", choices=HOSTS, help="Pause one website for 300 seconds")
    options.add_argument("--resume", choices=HOSTS, help="Reopen one website")
    args = parser.parse_args()
    if not (args.status or args.pause or args.resume):
        desktop()
        return 0
    action = "pause" if args.pause else "resume" if args.resume else "status"
    host = args.pause or args.resume
    confirmation = None
    if host:
        if not sys.stdin.isatty():
            parser.error("Changes require an interactive confirmation.")
        print(f"{action.upper()} {host} and its www alias" + (" for 300 seconds." if args.pause else "."), file=sys.stderr)
        print("Type the exact domain to proceed: ", file=sys.stderr, end="", flush=True)
        confirmation = sys.stdin.readline(256).rstrip("\r\n")
        if confirmation != host:
            parser.error("Cancelled. The domain did not match.")
    queue, deadline = start(action, host, confirmation)
    try:
        data = queue.get(timeout=max(0, deadline - monotonic()))
    except Empty:
        data = None
    if not data:
        print("Unknown result. Check the device profile and origin, then refresh status before retrying.", file=sys.stderr)
        return 1
    print(json.dumps(data, separators=(",", ":")))
    if not verified(data, action, host):
        print("Change unconfirmed. Refresh status before retrying.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
