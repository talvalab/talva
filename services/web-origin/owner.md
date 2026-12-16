# Talva website operator for Windows

The [desktop client](../../scripts/site_owner.py) controls six informational
origins through the [restricted operator](cmd/site-operator/main.go). It
cannot issue coins, manage validator keys, change DNS or access wallets.
The local development Owner Console uses a separate approval process.

## Before first use

Use the designated standard Windows account with Python 3.13, Tk 8.6,
Paramiko and the separately provisioned TPM device key. The only profile
used is `%LOCALAPPDATA%\Talva\Device\sites.json`. It must specify the
`talvaops` account, approved host and port, verified SHA256 SSH host key
fingerprint and enrolled key name. Keep the profile private and protected
against modification. The client cannot enroll a key or accept a new
server identity. The SSH server must enforce a forced command with no
shell, forwarding or additional privileges.

From the repository root on the enrolled PC, start the desktop client.

```powershell
python scripts/site_owner.py
```

Startup performs a single read. **Refresh status** retrieves a new
snapshot of all six sites. Times are UTC from the origin. The view
does not update automatically.

## Pause and verify

1. Select **Pause 5 min** for one domain. Check the domain carefully,
   then type its exact name and confirm. The origin will return HTTP
   503 to every visitor to that domain and its www alias for 300 seconds.
2. Verify the paused row, its expiry, and a neighboring website. A 503
   alone does not prove that an authorized pause is active. A zero status
   means no usable response was received.
3. Use **Reopen** with a new confirmation to resume early, or wait for
   expiry. Refresh and verify that HTTP 200 returns. Check CDN behavior
   independently because cached pages can remain visible.

The client also supports `--status` for sanitized JSON and the interactive
options `--pause DOMAIN` and `--resume DOMAIN`. Changes require typing the
domain at the prompt. The application accepts no arbitrary remote commands.
The client rejects duplicate or missing hosts, unexpected fields, oversized
responses and out-of-range values. A timeout can happen after the server
has changed state. Refresh before retrying to avoid extending a pause.

Device binding does not protect an unlocked Windows session from local
malware or prevent a separate server administrator from changing the
origin. Revoke the device's access independently if the PC is lost.
