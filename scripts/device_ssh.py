"""Use a Windows TPM-bound infrastructure key for one operator-selected SSH host."""
import argparse
import base64
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys

import paramiko

ALG="ecdsa-sha2-nistp256"
class DeviceKey(paramiko.ECDSAKey):
    def invoke(self,action,raw=b""):
        ps=Path(os.environ["SystemRoot"])/"System32/WindowsPowerShell/v1.0/powershell.exe"
        out=subprocess.run([ps,"-NoProfile","-NonInteractive","-File",Path(__file__).with_name("device-key.ps1"),
                            "-Operation",action,"-Name",self.label],
                           input=base64.b64encode(raw)+b"\n",stdout=subprocess.PIPE,check=True,timeout=50,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        return base64.b64decode(out.stdout.strip(),validate=True)

    def __init__(self,label,create=False):
        self.label=label
        coords=self.invoke("Enroll" if create else "Public")
        if len(coords)!=64:
            raise ValueError("Unexpected TPM response")
        pub=paramiko.Message()
        pub.add_string(ALG)
        pub.add_string("nistp256")
        pub.add_string(b"\x04"+coords)
        super().__init__(data=pub.asbytes())

    def can_sign(self):
        return True

    def sign_ssh_data(self,data,algorithm=None):
        if algorithm not in (None,ALG):
            raise ValueError("Unsupported algorithm")
        sig=self.invoke("Sign",sha256(data).digest())
        if len(sig)!=64:
            raise ValueError("Unexpected signature length")
        parts=paramiko.Message()
        parts.add_mpint(int.from_bytes(sig[:32],"big"))
        parts.add_mpint(int.from_bytes(sig[32:],"big"))
        result=paramiko.Message()
        result.add_string(ALG)
        result.add_string(parts.asbytes())
        return result

    def self_test(self):
        challenge=secrets.token_bytes(48)
        result=self.sign_ssh_data(challenge)
        if not self.verify_ssh_sig(challenge,paramiko.Message(result.asbytes())):
            raise RuntimeError("TPM signature validation failed")

def connect(profile):
    key=DeviceKey(profile["key"])
    sock=socket.create_connection((profile["host"],profile["port"]),timeout=12)
    transport=paramiko.Transport(sock)
    try:
        transport.start_client(timeout=15)
        actual=transport.get_remote_server_key().fingerprint
        if not secrets.compare_digest(actual,profile["fingerprint"]):
            raise RuntimeError("Stop. SSH server identity does not match the enrolled host.")
        transport.auth_publickey(profile["user"],key)
        if not transport.is_authenticated():
            raise PermissionError("Key rejected")
        return transport
    except Exception:
        transport.close()
        raise

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile",type=Path)
    parser.add_argument("--enroll",action="store_true")
    parser.add_argument("--command",help="Explicit remote administrator command. Defaults to a read-only identity check.")
    args=parser.parse_args()
    if args.enroll:
        if args.profile.exists():
            parser.error("Profile exists")
        profile={"host":input("Host: "),"port":int(input("Port: ")),"user":input("SSH user: "),
                 "fingerprint":input("Verified SHA256 fingerprint: "),"key":"Talva-SSH-"+secrets.token_hex(12)}
        key=DeviceKey(profile["key"],True)
        key.self_test()
        with args.profile.open("x",encoding="utf8") as file:
            json.dump(profile,file)
        print(key.get_name(),key.get_base64(),"Talva-device")
        return
    with connect(json.loads(args.profile.read_text(encoding="utf8"))) as connection:
        with connection.open_session(timeout=10) as channel:
            channel.settimeout(120)
            channel.set_combine_stderr(True)
            channel.exec_command(args.command or "id -un")
            channel.shutdown_write()
            while chunk:=channel.recv(32768):
                sys.stdout.buffer.write(chunk)
            sys.exit(channel.recv_exit_status())

if __name__=="__main__":
    main()
