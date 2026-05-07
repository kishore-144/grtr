<h1 align="center">🚀 grtr — Secure File Transfer CLI for Teams</h1>

<p align="center">
  <b>Send files between machines using nicknames, not IP addresses.<br/>
  Encrypted. Authenticated. Works on any network.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.0.1-blue.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/build-passing-brightgreen.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/license-MIT-yellow.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-orange.svg?style=flat-square" />
</p>

---

## What is grtr?

**grtr** is a command-line tool that lets you transfer files and folders between computers — on the same network or across the internet — using simple nicknames instead of IP addresses.

```
grtr serve mypc                        ← on the receiving machine
grtr send mypc ./deployment.zip        ← on the sending machine
```

Transfers are encrypted with TLS. Access is controlled by a shared token. No cloud, no accounts, no configuration files to distribute.

Built for **IT teams, developers, and sysadmins** who move files between machines regularly.

---

## Install

```bash
npm install -g grtr
```

Local setup (for testing):
```bash
git clone https://github.com/kishore-144/grtr.git
cd grtr
npm install
npm link
```

---

## Security Model

| Layer | How it works |
|---|---|
| **Encryption** | Every connection uses HTTPS/WSS (TLS). A self-signed cert is auto-generated on first run and stored in `~/.grtr/`. No setup required. |
| **Authentication** | An optional shared token is added as a header on every request. Only senders with the correct token are accepted. |
| **Self-signed certs** | Because the token provides authentication, `rejectUnauthorized` is set to `false` for the TLS handshake. This is the standard approach for internal tools — the token is the trust anchor. |

---

## Quick Start for IT Teams

**Step 1: Set up the receiver**

On the machine that will receive files:
```bash
grtr token rotate           # generate a shared secret
grtr token                  # copy this token — you'll need it on every sender
grtr serve myserver         # start the HTTPS receiver
```

**Step 2: Configure each sender**

On every machine that will send files:
```bash
grtr token set <paste-token-here>
grtr send myserver ./config-backup.zip
```

That's it. Files are encrypted in transit and only accepted from machines with the correct token.

---

## All Commands

### `grtr serve <nickname> [folder] [options]`

Start this machine as a receiver. Registers the nickname on your local network.

```bash
grtr serve mypc                          # save files to current directory
grtr serve mypc ~/Received               # save to a specific folder
grtr serve mypc ~/Received --port 8443   # use a custom port
grtr serve mypc ~/Received --confirm     # prompt before accepting each file
grtr serve mypc --daemon                 # run detached in the background
```

| Option | Description |
|---|---|
| `--confirm` | Display a prompt before accepting each incoming transfer. You have 25 seconds to accept or it auto-rejects. |
| `--daemon` | Detach the server process from the terminal. The PID is printed so you can kill it later. |
| `--port <n>` | Override the default port for this session only. |

---

### `grtr send <nickname> <path> [medium]`

Send a file or folder to a device by nickname.

```bash
grtr send mypc ./report.pdf              # send a single file
grtr send mypc ./project-folder         # folders are auto-zipped, auto-unzipped on receive
grtr send mypc,backup ./db-dump.sql     # send to multiple devices simultaneously
```

A live progress bar is shown during transfer:
```
  [████████████░░░░░░░░] 60%  (12.3 MB / 20.5 MB)
```

**How device lookup works:**
1. Checks `~/.grtr-nicknames.json` for a saved IP+port.
2. If not found, scans the local subnet (120 parallel probes, 250 ms timeout each). Typically completes in under 3 seconds.

---

### `grtr send <n1,n2,n3> <path>` — Broadcast to Multiple Devices

Separate nicknames with commas to send to many machines at once. All uploads run in parallel.

```bash
grtr send laptop,desktop,server01 ./patch.zip
```

---

### `grtr clip <nickname>`

Send your current clipboard text to another device as a `.txt` file.

```bash
grtr clip mypc
```

> **Linux note:** Requires `xclip` or `xsel`.
> ```bash
> sudo apt install xclip   # Debian/Ubuntu
> sudo dnf install xclip   # Fedora/RHEL
> ```
> macOS and Windows work out of the box.

---

### `grtr token` — Manage Authentication

```bash
grtr token                    # show the current token
grtr token rotate             # generate a new random token and save it
grtr token set <value>        # set a specific token (for sharing between machines)
grtr token clear              # remove the token (reverts to open access)
```

The token is stored in `~/.grtr.json`. Copy it to each machine that needs to send or receive files.

**To share a token across machines:**
```bash
# On the server, generate a token:
grtr token rotate
# Copy the printed token to each client machine:
grtr token set abc123def456...
```

---

### `grtr port <number>` — Set Default Port

```bash
grtr port 8443
```

Changes the default port stored in `~/.grtr.json`. All future `grtr serve` calls use this port unless `--port` is specified.

---

### `grtr list` / `grtr forget`

```bash
grtr list                     # show all saved nicknames, IPs, and ports
grtr forget server01          # remove a stale nickname
```

Example output from `grtr list`:
```
NICKNAME            IP ADDRESS       PORT
────────────────────────────────────────
laptop              192.168.1.10     5050
desktop             192.168.1.25     5050
server01            10.0.0.5         8443
```

---

### `grtr install <nickname> [folder] [--port]` — Auto-Start on Login

Generate an OS service file so grtr starts automatically when the machine boots or the user logs in.

```bash
grtr install myserver ~/Received --port 5050
```

| Platform | What it creates | Command to activate |
|---|---|---|
| **Linux** | `~/.config/systemd/user/grtr.service` | `systemctl --user enable --now grtr` |
| **macOS** | `~/Library/LaunchAgents/io.grtr.server.plist` | `launchctl load <path>` |
| **Windows** | A scheduled task (via `schtasks`) | Runs automatically at next login |

No administrator privileges required on any platform.

---

### `grtr relay [--port]` — WAN Relay Server

Start a relay server that bridges devices on different networks. Anyone with the relay URL and token can transfer files through it.

```bash
grtr relay                    # start relay on default port 9090
grtr relay --port 8080        # use a custom port
```

The relay uses WSS (WebSocket Secure) with the same TLS cert as the receiver. Set the relay URL on each client:

```bash
grtr newapi https://your-relay-server.com:9090
grtr mode wan
```

Then `grtr serve` and `grtr send` work exactly as before, but data flows through the relay instead of directly.

---

### `grtr mode <lan|wan>`

```bash
grtr mode lan    # use direct LAN connection (default)
grtr mode wan    # route transfers through the relay API
```

---

### `grtr newapi <url>`

```bash
grtr newapi https://relay.yourcompany.com:9090
```

Saves the relay URL. Used when `mode` is `wan`.

---

## Configuration Files

All config is local — no accounts, no cloud sync.

| File | Contents |
|---|---|
| `~/.grtr.json` | Mode, relay URL, token, default port |
| `~/.grtr-nicknames.json` | Nickname → `{ ip, port }` mappings |
| `~/.grtr/cert.pem` | Auto-generated TLS certificate (10-year validity) |
| `~/.grtr/key.pem` | TLS private key (mode 600 — owner-only) |
| `~/.grtr/grtr.log` | Service log file (macOS LaunchAgent only) |

---

## Troubleshooting

**Transfer fails with `ECONNREFUSED`**
- Make sure the receiver is running: `grtr serve <nickname>`
- Check both machines are on the same network (LAN mode)
- On Windows: allow Node.js through the firewall (port 5050 by default)

**`Unauthorized` error during transfer**
- Both sender and receiver must have the same token in `~/.grtr.json`
- Run `grtr token` on both machines and confirm the values match
- To reset: run `grtr token rotate` on the receiver, then `grtr token set <value>` on each sender

**Device not found during LAN scan**
- Run `grtr serve <nickname>` on the receiver first — this registers the IP+port
- If the receiver uses a non-default port, run `grtr serve` once so the port is cached

**Clipboard fails on Linux**
- Install xclip: `sudo apt install xclip`

---

## Technology Stack

| Tool | Role |
|---|---|
| Node.js 18+ | Runtime |
| Express | HTTPS receiver server |
| HTTPS / TLS | Encrypted transport (self-signed cert via `selfsigned`) |
| Axios | HTTP/S file transfer client |
| `ws` | WebSocket relay (WAN mode) |
| Archiver | Folder compression |
| extract-zip | Automatic folder unzip on receive |
| Multer | Multipart file upload handling |
| Commander.js | CLI argument parsing |
| Chalk | Terminal colours |

---

## Development

```bash
git clone https://github.com/kishore-144/grtr.git
cd grtr
npm install
npm link              # install globally for testing
npm run tests-ci      # run full test suite
npm run coverage      # generate coverage report
```

---

## License

MIT — free to use, modify, and distribute.

---

<p align="center">
  <b>No IPs. No cloud. No fuss. Encrypted by default.</b>
</p>
