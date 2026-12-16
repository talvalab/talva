"""Exercise the real POSIX terminal path; not a Windows console test."""
import sys, json, os, pty, secrets, select, subprocess, tempfile
from pathlib import Path

def run(args, prompts, success=True):
    master, slave = pty.openpty()
    p = subprocess.Popen([*program, *args], stdin=slave, stderr=slave, stdout=subprocess.PIPE)
    try:
        seen = b''
        for prompt, response in prompts:
            while prompt not in seen:
                assert select.select([master], [], [], 5)[0], 'native prompt timed out'
                seen += os.read(master, 16384)
                assert pw not in seen and fresh not in seen
            seen = b''
            os.write(master, response+b'\n')
        data = p.communicate(timeout=10)[0]
        assert (p.returncode == 0) == success
        assert pw not in data and fresh not in data
        return data.decode()
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
        os.close(master)
        os.close(slave)

program=[".build/talva-wallet"]
with tempfile.TemporaryDirectory() as d:
    pw, fresh = (secrets.token_hex(24).encode() for _ in range(2))
    new = lambda p: [(b'New passphrase: ', p), (b'Repeat passphrase: ', p)]
    original = lambda p: [(b'Original passphrase: ', p)]
    unlock = [(b'Passphrase: ', pw)]
    a,b,c = (Path(d)/n for n in ['a','b','c'])
    ident = run(['create',a],new(pw))
    assert run(['backup',a,b],new(fresh)+original(pw)) == ident
    assert run(['recover',b,c],new(pw)+original(fresh)) == ident
    assert run(['inspect',c],unlock) == ident
    sender = ident.splitlines()[0]
    gen = '1'*64
    body = ['talva-tx','1','talva-devnet-1','771811',gen,'register',sender,'0x'+sender[-40:],'ml-dsa-65','1','0','100','','0','','100000','1','0','']
    approve = lambda: ['approve',c,gen,json.dumps(body,separators=(',',':'))]
    run(approve(), [(b'> ', b'NO')], False)
    assert json.loads(run(approve(), [(b'> ', b'SIGN')]+unlock))[0] == body
    body[5]='anything'
    run(approve(), [], False)
    print('PASS: POSIX terminal create / backup / recover / inspect / cancel / approve / unknown action')
    if '--live' in sys.argv:
        assert os.environ['TALVA_GENESIS']
        program=['node','wallet.ts']
        recipient=Path(d)/'recipient'
        addr = run(['create',recipient],new(pw)).strip().splitlines()[1]
        def submit(*args):
            r=json.loads(run(args,unlock+[(b'> ', b'SIGN')]+unlock))
            assert r['status']=='success'
            print(r['kind'], r['height'], r['txId'])
        submit('register',a)
        submit('register',recipient)
        from decimal import Decimal
        before=Decimal(json.loads(run(['account',recipient],unlock))['tlv'])
        submit('transfer',c,addr,'0.123')
        assert Decimal(json.loads(run(['account',recipient],unlock))['tlv'])-before==Decimal('0.123')
        v=json.loads(run(['validators'],[]))[0]['id']
        submit('delegate',a,v,'0.01')
        submit('undelegate',a,v,'0.01')
        assert len(json.loads(run(['history',c],unlock)))==4
        print('PASS: ML-DSA registrations + recovered vault transfer + observed balance + delegation and unbond request')
