"""Opt-in POSIX test. Consumes two grants on a throwaway local supervisor only."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import pty
import re
import secrets
import select
import subprocess
import tempfile
import uuid
from urllib.request import build_opener, ProxyHandler, Request

ROOT = Path(__file__).resolve().parent
WALLET = ROOT.parent / 'wallet-desktop' / 'wallet.ts'
EXTENSION = 'a' * 32
PASSWORD = secrets.token_hex(24).encode()
OPENER = build_opener(ProxyHandler({}))


def until(fd, marker):
    data = b''
    while marker not in data:
        assert select.select([fd], [], [], 20)[0], 'Native prompt timed out'
        data += os.read(fd, 16384)
        assert PASSWORD not in data
    return data


def invoke(*args):
    master, slave = pty.openpty()
    p = subprocess.Popen(['node', WALLET, *args], stdin=slave, stderr=slave, stdout=subprocess.PIPE)
    try:
        prompts = ([(b'New passphrase: ', PASSWORD), (b'Repeat passphrase: ', PASSWORD)]
                   if args[0] == 'create' else
                   [(b'Passphrase: ', PASSWORD), (b'> ', b'SIGN'), (b'Passphrase: ', PASSWORD)])
        for prompt, value in prompts:
            until(master, prompt)
            os.write(master, value + b'\n')
        out = p.communicate(timeout=60)[0]
        assert p.returncode == 0 and PASSWORD not in out
        return out.decode()
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
        os.close(master)
        os.close(slave)


def request(secret, **fields):
    nonce = str(uuid.uuid4())
    raw = json.dumps({'nonce': nonce, **fields}, separators=(',', ':')).encode()

    def tag(domain, data):
        return hmac.digest(secret, domain.encode() + b'\n' + data, hashlib.sha256).hex()

    req = Request('http://127.0.0.1:19463/wallet', data=raw, headers={
        'Origin': 'chrome-extension://' + EXTENSION, 'Content-Type': 'application/json',
        'X-Talva': tag('request', raw)})
    with OPENER.open(req, timeout=15) as response:
        out = response.read(4096)
        assert hmac.compare_digest(response.headers['X-Talva'], tag(nonce, out))
        return json.loads(out)


def balance(addr):
    with OPENER.open('http://127.0.0.1:18545/v1/accounts/' + addr[7:71], timeout=5) as response:
        return int(json.load(response)['balance'])


def run(folder):
    sender, recipient = folder / 'sender', folder / 'recipient'
    first, second = (invoke('create', f).splitlines()[1] for f in (sender, recipient))
    for f in (sender, recipient):
        assert json.loads(invoke('register', f))['status'] == 'success'
    before = balance(second)
    master, slave = pty.openpty()
    p = subprocess.Popen(['node', ROOT / 'companion.mjs', EXTENSION, sender], stdin=slave, stderr=slave)
    try:
        until(master, b'Passphrase: ')
        os.write(master, PASSWORD + b'\n')
        session = re.search(rb'only\): ([a-f0-9]{32})', until(master, b'Ctrl+C to revoke')).group(1)
        for confirm in (False, True):
            view = request(session)
            assert view['genesis'] == os.environ['TALVA_GENESIS'] and view['address'] == first
            assert request(session, ticket=view['ticket'], to=second, amount='0.123')['state'] == 'review'
            prompt = until(master, b'> ')
            assert first.encode() in prompt and second.encode() in prompt
            if not confirm:
                os.write(master, b'NO\n')
                until(master, b'Not submitted.')
                assert request(session)['state'] == 'cancelled' and balance(second) == before
                continue
            os.write(master, b'SIGN\n')
            until(master, b'Passphrase: ')
            os.write(master, PASSWORD + b'\n')
            until(master, b'Receipt: success')
            receipt = request(session)
            assert receipt['state'] == 'success' and len(receipt['hash']) == 64
            assert balance(second) - before == 123000000000000000
        print('PASS: two native vaults, pinned loopback session, reject, SIGN, receipt and exact 0.123 TLV delta')
    finally:
        if p.poll() is None:
            p.terminate()
            p.wait(timeout=5)
        os.close(master)
        os.close(slave)


if __name__ == '__main__':
    if not re.fullmatch('[0-9a-f]{64}', os.getenv('TALVA_GENESIS', '')) or os.getenv('TALVA_RPC', 'http://127.0.0.1:18545') != 'http://127.0.0.1:18545':
        raise SystemExit('Set TALVA_GENESIS from a disposable local devnet on port 18545')
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
