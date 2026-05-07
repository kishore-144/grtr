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
  <img src="https://img.shields.io/badge/Node.js-18%2B-green.svg?style=flat-square" />
</p>

---

## The Problem grtr Solves

Sharing a file between two computers on the same network sounds simple — but in practice it involves:

- Looking up someone's IP address (`ipconfig`, `ifconfig`)
- Setting up SSH or a shared drive
- Using a cloud service (which means the file leaves your network)
- Emailing it to yourself

**grtr removes all of that.** You give each machine a nickname once. After that, sending a file is a single command — no IPs, no cloud, no setup every time.

```
Machine A (receiver):   grtr serve alice
Machine B (sender):     grtr send alice ./quarterly-report.xlsx
```

The transfer is encrypted with TLS and optionally locked behind a shared token. Nothing leaves your network unless you explicitly set up WAN relay mode.

---

## Who Should Use grtr

| Role | Typical Use |
|---|---|
| **IT Admins** | Push config files, scripts, or patches to multiple machines at once |
| **Developers** | Share build artifacts or database dumps between dev machines |
| **Sysadmins** | Move log archives or backups between servers without touching cloud storage |
| **Support Teams** | Quickly receive diagnostic files from user machines |
| **Any office** | Share large files that are too big for email and shouldn't go to the cloud |

---

## Table of Contents

- [Install](#install)
- [How grtr Works](#how-grtr-works)
- [Security Model](#security-model)
- [Quick Start](#quick-start)
- [IT Office Setup Guide](#it-office-setup-guide)
- [Command Reference](#command-reference)
  - [serve](#grtr-serve----start-the-receiver)
  - [send](#grtr-send----transfer-a-file-or-folder)
  - [clip](#grtr-clip----send-clipboard-text)
  - [list / forget](#grtr-list-and-grtr-forget----manage-saved-nicknames)
  - [token](#grtr-token----authentication)
  - [port](#grtr-port----change-the-default-port)
  - [install](#grtr-install----auto-start-on-login)
  - [relay](#grtr-relay----wan-mode)
  - [mode / newapi](#grtr-mode-and-grtr-newapi----switch-networks)
- [WAN Mode: Transferring Across Networks](#wan-mode-transferring-across-networks)
- [Configuration Files](#configuration-files)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

---

## Install

**Requirements:** Node.js 18 or higher.

```bash
# Install globally (recommended)
npm install -g grtr

# Verify the install
grtr --version
```

**To install from source** (for contributors or testing unreleased changes):

```bash
git clone https://github.com/kishore-144/grtr.git
cd grtr
npm install
npm link        # makes the `grtr` command available globally
grtr --version  # should print the version from package.json
```

To unlink when done testing:
```bash
npm unlink -g grtr
```

---

## How grtr Works

Understanding the internals helps you debug problems and configure grtr correctly.

### LAN Mode (default)

```
  Sender machine                          Receiver machine
  ─────────────                           ────────────────
  grtr send alice ./file.pdf              grtr serve alice
         │                                      │
         │  1. Look up 'alice' in               │
         │     ~/.grtr-nicknames.json            │
         │                                      │
         │  2. If not found: scan               │
         │     192.168.1.1–255 (HTTPS)          │
         │     asking each: "are you alice?"    │
         │                                      │
         │  3. Send pre-flight request ─────────▶ /request
         │     (confirm mode: ask user)         │
         │     ◀───────────── { accepted: true }│
         │                                      │
         │  4. POST file via HTTPS ─────────────▶ /upload
         │     with token header                │  (saves to disk,
         │     and progress bar                 │   auto-unzips folders)
         │                                      │
         ◀──── 200 OK ──────────────────────────│
```

### WAN Mode (across networks)

```
  Sender                  Relay server              Receiver
  ──────                  ────────────              ────────
  grtr send alice …       grtr relay                grtr serve alice
         │                      │                        │
         │──── connect WSS ────▶│◀──── connect WSS ──────│
         │                      │   (on startup, if      │
         │                      │    mode=wan)            │
         │                      │                        │
         │── "send alice" ─────▶│──── "incoming" ───────▶│
         │◀─── "go" ────────────│◀──── "ready" ──────────│
         │                      │                        │
         │──── binary chunks ──▶│──── binary chunks ─────▶│
         │                      │                        │
         │◀─── "done" ──────────│──── "done" ────────────▶│
```

### Device Discovery

When you run `grtr send alice ./file.pdf` and `alice` is not in your nicknames file, grtr scans the entire local subnet:

1. Detects your network interface (e.g., `192.168.1.45`)
2. Extracts the subnet (`192.168.1`)
3. Fires **120 simultaneous HTTPS requests** to `.1` through `.255`
4. Each request has a **250 ms timeout** — the whole scan finishes in ~2–3 seconds
5. Stops immediately when it finds a machine that responds with `{ nickname: "alice" }`
6. Saves the result to `~/.grtr-nicknames.json` for instant lookups next time

Virtual adapters (Docker, WSL, Hyper-V, VMware) are filtered out automatically so you only scan real physical interfaces.

---

## Security Model

grtr uses two layers of protection together:

### Layer 1 — TLS Encryption

Every connection (HTTP and WebSocket) is encrypted with TLS. On the very first run of `grtr serve` or `grtr relay`, a self-signed certificate is generated automatically:

```
~/.grtr/cert.pem   — the certificate (shared as needed)
~/.grtr/key.pem    — the private key (mode 0600 — readable only by you)
```

The cert is valid for **10 years** and never expires mid-deployment. You do not need to manage renewals.

> **Why self-signed instead of Let's Encrypt?**
> Let's Encrypt requires a public domain name. grtr is designed for private networks where machines don't have domain names. Self-signed certs provide the same encryption — the token (Layer 2) handles trust.

### Layer 2 — Shared Token Authentication

A 64-character hex token acts as a shared secret. The sender includes it on every request as a header (`x-grtr-token`). The receiver rejects any request without the correct token with `HTTP 401 Unauthorized`.

This means:
- Even if someone on your network captures your encrypted traffic, they cannot replay requests without the token
- Even if a machine has the wrong token configured, it cannot send or receive files
- Rotating the token instantly locks out any previously authorized sender

### Combined effect

| Threat | Protected by |
|---|---|
| Someone eavesdropping on the network | TLS encryption |
| Unauthorized machine pushing files | Token authentication |
| Token brute-force | 64-character random hex = 2^256 combinations |
| Stale access after personnel change | `grtr token rotate` invalidates all old tokens |

> **Note:** `rejectUnauthorized` is set to `false` on the sender side, meaning the sender does not verify the receiver's certificate against a CA. This is intentional — the token provides the authentication that a CA would normally provide. This is the same trust model used by tools like Vault, internal APIs, and most enterprise service meshes.

---

## Quick Start

The fastest way to get a file from one machine to another:

**Machine A (the receiver) — run this first:**
```bash
grtr serve mypc
```

You'll see:
```
Registered nickname mypc at 192.168.1.42
🌐 Serving as 'mypc' on port 5050 (HTTPS)
⚠ No token set — run: grtr token rotate
```

**Machine B (the sender):**
```bash
grtr send mypc ./report.pdf
```

You'll see:
```
📤 Transferring 'report.pdf' to mypc (192.168.1.42:5050)...
  [████████████████████] 100%  (2.4 MB / 2.4 MB)
✅ Transfer completed successfully!
```

**Machine A (receiver) sees:**
```
✅ Received: report.pdf
```

The file is saved in the directory where `grtr serve` was run.

> This basic example has no token. For production use, see the [IT Office Setup Guide](#it-office-setup-guide) below.

---

## IT Office Setup Guide

This guide sets up grtr properly for a shared team environment: encrypted, authenticated, and always running.

### Step 1 — Install on all machines

```bash
npm install -g grtr
```

Run this on every machine that will send or receive files.

### Step 2 — Generate a shared token

Pick one machine (typically the main file server or your own workstation) and run:

```bash
grtr token rotate
```

Output:
```
✔ New token saved:
a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4
Share this token with every device that needs to send/receive files.
```

Copy that 64-character token. You'll paste it on every other machine in Step 3.

> **Keep this token secret.** Anyone with it can send files to any machine running `grtr serve` with this token. If a device is compromised or a team member leaves, run `grtr token rotate` to immediately invalidate all old tokens.

### Step 3 — Set the token on every other machine

On each machine that will send or receive files, paste the token from Step 2:

```bash
grtr token set a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4
```

Output:
```
✔ Token saved.
```

### Step 4 — Start each receiver

On every machine that will receive files, start the server. The `--daemon` flag runs it in the background so you can close the terminal.

```bash
grtr serve alice ~/Received --daemon
```

Output:
```
✔ grtr server started in background. PID: 12847
```

Files sent to `alice` will be saved in `~/Received/`.

### Step 5 — Auto-start on login (optional but recommended)

So the receiver restarts automatically after reboots:

```bash
grtr install alice ~/Received
```

Follow the printed instructions for your OS. The service needs no admin rights.

### Step 6 — Send files

From any machine with the token set:

```bash
grtr send alice ./important-document.pdf
```

It just works. No IPs, no SSH setup, no cloud.

---

## Command Reference

### `grtr serve` — Start the Receiver

Start this machine as a file receiver under a nickname. The server listens for HTTPS connections and saves received files to disk.

```bash
grtr serve <nickname> [output-folder] [options]
```

**Arguments:**

| Argument | Required | Description |
|---|---|---|
| `<nickname>` | Yes | The name this machine will be known as on the network (e.g., `alice`, `server01`) |
| `[output-folder]` | No | Where to save received files. Defaults to the current directory. |

**Options:**

| Option | Description |
|---|---|
| `--port <number>` | Listen on this port instead of the default (5050). Useful if 5050 is taken by another service. |
| `--confirm` | Before saving each incoming file, show a prompt in the terminal. You have 25 seconds to type `y` and press Enter. If you don't respond, the transfer is auto-rejected and the sender is notified. |
| `--daemon` | Run the server as a background process and exit the terminal. The process ID (PID) is printed so you can kill it later with `kill <PID>` (Linux/macOS) or Task Manager (Windows). |

**Examples:**

```bash
# Most basic usage — saves files to current directory
grtr serve mypc

# Save received files to a dedicated folder
grtr serve mypc ~/Downloads/received

# Use a non-default port (useful if 5050 is already in use)
grtr serve mypc ~/Downloads --port 8443

# Require manual approval before each transfer
grtr serve mypc ~/Downloads --confirm

# Run in the background — terminal can be closed
grtr serve mypc ~/Downloads --daemon

# Full combination: custom folder, custom port, background, with approval
grtr serve mypc ~/Downloads --port 8443 --confirm --daemon
```

**What you see when it starts:**
```
Registered nickname mypc at 192.168.1.42
🌐 Serving as 'mypc' on port 5050 (HTTPS)
📁 Saving files to: /home/alice/Downloads/received
🔑 Token authentication: enabled
🔒 Confirm mode: you will be prompted before each transfer.
```

**What happens when a file arrives:**
```
✅ Received: quarterly-report.xlsx
```

Or for a folder (auto-unzipped):
```
✅ Received folder: project-backup/
```

Or in confirm mode:
```
📨 'budget.xlsx' (1.2 MB) from bob-laptop — Accept? [y/N]
```

---

### `grtr send` — Transfer a File or Folder

Send a file or folder to any machine running `grtr serve`.

```bash
grtr send <nickname> <path> [medium]
```

**Arguments:**

| Argument | Required | Description |
|---|---|---|
| `<nickname>` | Yes | The nickname of the receiving machine. Can be comma-separated for multiple targets. |
| `<path>` | Yes | Path to the file or folder you want to send. Absolute or relative paths both work. |
| `[medium]` | No | `lan` or `wan`. Reserved for future routing control. Currently the mode set by `grtr mode` takes effect. |

**Sending a single file:**

```bash
grtr send bob-pc ./notes.txt
grtr send bob-pc /absolute/path/to/file.zip
grtr send bob-pc "C:\Users\Alice\Desktop\report.xlsx"   # Windows paths with spaces
```

**Sending a folder:**

Folders are automatically compressed into a `.zip` before sending, then automatically extracted on the receiver's end. You don't need to do anything manually — the receiver gets the folder exactly as it was.

```bash
grtr send bob-pc ./project-folder
grtr send bob-pc ./database-backup/
```

On the sender:
```
📦 Compressing folder before transfer...
📤 Transferring 'project-folder.zip' to bob-pc (192.168.1.55:5050)...
  [████████████████████] 100%  (45.2 MB / 45.2 MB)
✅ Transfer completed successfully!
```

On the receiver:
```
✅ Received folder: project-folder/
```

**Sending to multiple machines at once (broadcast):**

Separate nicknames with commas — no spaces. All transfers run at the same time in parallel. This is useful for pushing the same file to an entire team or fleet of machines.

```bash
grtr send alice,bob,charlie ./team-update.pdf
grtr send server01,server02,server03 ./config.json
```

Output:
```
📡 Sending to 3 device(s) in parallel...
✅ Transfer completed successfully!   ← alice
✅ Transfer completed successfully!   ← bob
✅ Transfer completed successfully!   ← charlie
```

**Progress bar:**

Every transfer shows a live progress bar so you know how long it will take:

```
  [████████████░░░░░░░░] 62%  (31.0 MB / 50.0 MB)
```

The bar shows percentage and exact bytes transferred. For multi-device sends, progress bars are suppressed per-device (they would overlap), and each device prints a status line when done.

**How grtr finds the target machine:**

1. **Cached lookup** — checks `~/.grtr-nicknames.json`. If the nickname is there with a known IP and port, it connects directly. This is instant.

2. **LAN scan** — if the nickname is not cached, grtr automatically scans your local network. It fires 120 simultaneous HTTPS probes across your subnet (e.g., `192.168.1.1` through `192.168.1.255`), each with a 250 ms timeout. As soon as it finds a machine that responds with the matching nickname, it stops scanning and connects. The whole scan typically takes 2–3 seconds.

   ```
   🔧 Gathering network interfaces...
   🔎 Will scan subnets: 192.168.1
   🔎 Scanning 255 addresses with concurrency 120...
   .....
   ✅ Device 'bob-pc' found at 192.168.1.55
   ```

3. The discovered IP+port is **not** automatically cached to the nicknames file — the receiver registers itself when `grtr serve` runs. If you want instant lookups, make sure the receiver runs `grtr serve` first.

---

### `grtr clip` — Send Clipboard Text

Reads whatever text is in your system clipboard and sends it to another machine as a plain text `.txt` file. Useful for sharing terminal output, code snippets, error messages, or URLs without opening a separate app.

```bash
grtr clip <nickname>
```

**Example:**

1. Copy some text (an error log, a command output, a URL, etc.)
2. Run `grtr clip bob-pc`
3. Bob's machine receives a file named `grtr-clip-<timestamp>.txt` with your clipboard content

**Platform support:**

| Platform | Tool used | Notes |
|---|---|---|
| **macOS** | `pbpaste` (built-in) | Works out of the box |
| **Windows** | PowerShell `Get-Clipboard` (built-in) | Works on Windows 10+ |
| **Linux (X11)** | `xclip` | Must be installed separately |
| **Linux (fallback)** | `xsel` | Used if xclip is not available |

If you're on Linux and see an error, install xclip:
```bash
sudo apt install xclip      # Debian, Ubuntu, Mint
sudo dnf install xclip      # Fedora, RHEL, CentOS
sudo pacman -S xclip        # Arch Linux
```

---

### `grtr list` and `grtr forget` — Manage Saved Nicknames

**`grtr list`** shows every nickname that has been registered, along with the last known IP address and port.

```bash
grtr list
```

Example output:
```
NICKNAME            IP ADDRESS       PORT
────────────────────────────────────────────
alice               192.168.1.10     5050
bob-pc              192.168.1.25     5050
server01            10.0.0.5         8443
backup-nas          10.0.0.20        5050
```

Nicknames are saved automatically whenever `grtr serve` is run on a machine. The IP is updated each time `grtr serve` runs, so it stays current even if the machine gets a new DHCP address.

---

**`grtr forget <nickname>`** removes a nickname from the saved list.

```bash
grtr forget server01
```

Output:
```
✔ Forgot 'server01'.
```

**When to use it:**
- A machine has been retired or renamed
- A machine's IP changed permanently and you want a clean slate
- You mistyped a nickname and want to remove the bad entry

After forgetting, the next `grtr send` to that nickname will trigger a fresh LAN scan to find it.

---

### `grtr token` — Authentication

Authentication in grtr works like a password shared between all your machines. Any machine with the correct token can send files to any receiver with the same token. Machines without the token (or with the wrong one) are rejected immediately.

**View the current token:**
```bash
grtr token
```
Output (if set):
```
a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4
```
Output (if not set):
```
No token set (open access). Run: grtr token rotate
```

---

**Generate a new random token:**
```bash
grtr token rotate
```
This creates a new 64-character cryptographically random token and saves it to `~/.grtr.json`. The old token is permanently discarded — any sender still using it will immediately get `401 Unauthorized`.

Output:
```
✔ New token saved:
a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4
Share this token with every device that needs to send/receive files.
```

> Run `grtr token rotate` any time a device is lost, stolen, or removed from the team. All other devices just need to run `grtr token set <new-token>` and they're back online.

---

**Set a specific token value** (used when distributing a pre-agreed token to multiple machines):
```bash
grtr token set a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4
```
Output:
```
✔ Token saved.
```

---

**Remove the token** (reverts to open access — anyone on the network can send files):
```bash
grtr token clear
```
Output:
```
⚠ Token cleared — server is now open access.
```

Only do this in trusted, isolated environments like a closed dev LAN.

---

**How to share a token across your team:**

```bash
# 1. On any one machine, generate the token:
grtr token rotate
#    Copy the printed value.

# 2. On every other machine, set the same token:
grtr token set <paste-value-here>

# 3. All machines can now send and receive from each other.
```

You can also distribute `~/.grtr.json` directly via your configuration management system (Ansible, Puppet, Chef, etc.) since it is a plain JSON file.

---

### `grtr port` — Change the Default Port

By default, grtr uses port **5050**. If that port is already used by another service, or your IT policy requires a specific port, you can change it.

```bash
grtr port <number>
```

Valid range: 1–65535. Ports below 1024 require administrator/root privileges to bind.

**Example:**
```bash
grtr port 8443
```
Output:
```
✔ Default port set to 8443
```

After this, all future `grtr serve` calls will listen on 8443 automatically. The port is also stored alongside the IP in `~/.grtr-nicknames.json`, so senders that have already connected will use the correct port without any reconfiguration.

**To use a different port for one session only** (without changing the saved default):
```bash
grtr serve mypc ~/Received --port 9000
```

---

### `grtr install` — Auto-Start on Login

Generates an OS-native service file so `grtr serve` starts automatically whenever the machine boots or the user logs in. This is the right way to run a permanent receiver.

```bash
grtr install <nickname> [output-folder] [--port <number>]
```

**Linux — creates a systemd user service:**

```bash
grtr install myserver ~/Received --port 5050
```

Output:
```
✔ Service file: /home/alice/.config/systemd/user/grtr.service
Run these commands to enable it:
  systemctl --user daemon-reload
  systemctl --user enable --now grtr
```

The service uses `Restart=always` with a 5-second delay, so it comes back automatically after crashes.

To check status, view logs, or stop the service:
```bash
systemctl --user status grtr
journalctl --user -u grtr -f      # live logs
systemctl --user stop grtr
```

---

**macOS — creates a LaunchAgent:**

```bash
grtr install myserver ~/Received
```

Output:
```
✔ LaunchAgent: /Users/alice/Library/LaunchAgents/io.grtr.server.plist
Load with:
  launchctl load /Users/alice/Library/LaunchAgents/io.grtr.server.plist
```

The LaunchAgent uses `KeepAlive = true`, which means macOS will restart the process automatically if it exits. Logs are saved to `~/.grtr/grtr.log`.

To stop it:
```bash
launchctl unload ~/Library/LaunchAgents/io.grtr.server.plist
```

---

**Windows — creates a Scheduled Task:**

```bash
grtr install myserver C:\Received
```

Output:
```
✔ Scheduled task 'grtr-myserver' created.
grtr will start automatically at next login.
```

The task uses `/sc ONLOGON` which runs the process every time the user logs into Windows. No administrator rights are required.

To manage it:
```bash
schtasks /query /tn "grtr-myserver"      # check status
schtasks /end /tn "grtr-myserver"        # stop it
schtasks /delete /tn "grtr-myserver" /f  # remove it
```

---

### `grtr relay` — WAN Mode

The relay is a server that forwards file transfers between machines that are on **different networks** — for example, one machine in the office and another working remotely.

```bash
grtr relay [--port <number>]
```

**Starting a relay:**
```bash
grtr relay                  # starts on port 9090 (default)
grtr relay --port 8080      # use a different port
```

Output:
```
☁️  WAN relay listening on port 9090 (WSS)
  Token authentication: enabled
```

The relay uses WSS (WebSocket Secure) with TLS encryption — the same certificate as the receiver. If a token is configured on the relay machine, all clients must have the same token.

**The relay machine needs:**
- A public IP address or hostname that both sender and receiver can reach
- Port 9090 (or your chosen port) open in the firewall

**Setting up clients to use the relay:**
```bash
# On every machine (sender and receiver):
grtr newapi https://relay.yourcompany.com:9090
grtr mode wan
```

After this, `grtr serve` and `grtr send` work exactly the same as before — the relay handles the routing transparently.

**Full WAN setup walkthrough:**

```bash
# ── On the relay machine (public server) ──────────────────────────────────
grtr token rotate                              # generate shared token
grtr relay --port 9090                         # start relay

# ── On the office machine (receiver) ──────────────────────────────────────
grtr token set <relay-token>
grtr newapi https://relay.yourcompany.com:9090
grtr mode wan
grtr serve office-pc ~/Received               # connects to relay automatically

# ── On the remote machine (sender) ────────────────────────────────────────
grtr token set <relay-token>
grtr newapi https://relay.yourcompany.com:9090
grtr mode wan
grtr send office-pc ./work-files.zip          # routed through relay
```

---

### `grtr mode` and `grtr newapi` — Switch Networks

**`grtr mode <lan|wan>`** — toggle between LAN and WAN:

```bash
grtr mode lan    # direct connection on local network (default)
grtr mode wan    # route through the relay set by grtr newapi
```

The setting is saved to `~/.grtr.json` and persists across sessions.

**`grtr newapi <url>`** — set the relay server URL:

```bash
grtr newapi https://relay.yourcompany.com:9090
```

This URL is used when `mode` is `wan`. It supports both `https://` and `http://` — grtr automatically converts to `wss://` or `ws://` for the WebSocket connection.

---

## WAN Mode: Transferring Across Networks

This section explains WAN mode in depth for IT teams with remote workers or distributed offices.

### When you need WAN mode

LAN mode works when both machines are on the **same physical network or VPN subnet**. If they are on completely different networks (e.g., one is at home, one is in the office), you need WAN mode.

WAN mode requires you to host a relay server somewhere both machines can reach — a VPS, a cloud instance, or a machine in your DMZ.

### What the relay server does

The relay does **not** see unencrypted file content. It receives the TLS-encrypted WebSocket stream from the sender and forwards the binary chunks directly to the receiver. It is purely a conduit.

```
Sender ──(TLS)──▶ Relay ──(TLS)──▶ Receiver
                 (only forwards bytes,
                  does not decrypt)
```

### Requirements for the relay server

- Public IP or DNS name reachable from both sender and receiver
- Node.js 18+ installed
- Port open in the firewall (default: 9090)
- Same token as sender and receiver

### Minimum VPS spec

grtr relay is a lightweight Node.js process. A 1-core, 512 MB RAM VPS is sufficient for a small team. Bandwidth is your main cost — a 1 GB file transfer uses ~1 GB of relay bandwidth.

---

## Configuration Files

grtr stores everything in your home directory. There is no global config and no registry entries.

### `~/.grtr.json`

Main configuration file. Created automatically on first use.

```json
{
  "mode": "lan",
  "api": "https://relay.yourcompany.com:9090",
  "token": "a3f9c2e17d4b8e5f1a2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4",
  "port": 5050
}
```

| Field | Default | Description |
|---|---|---|
| `mode` | `"lan"` | `"lan"` for direct connections, `"wan"` for relay |
| `api` | (example URL) | Relay server URL — set with `grtr newapi` |
| `token` | `null` | Shared authentication token — set with `grtr token` |
| `port` | `5050` | Default server port — set with `grtr port` |

---

### `~/.grtr-nicknames.json`

Stores the IP address and port for each known nickname. Updated automatically when `grtr serve` runs on any machine.

```json
{
  "alice": { "ip": "192.168.1.10", "port": 5050 },
  "server01": { "ip": "10.0.0.5", "port": 8443 },
  "legacy-machine": "192.168.1.99"
}
```

> grtr reads both formats. Entries with just an IP string (from older versions) are treated as port 5050.

---

### `~/.grtr/cert.pem` and `~/.grtr/key.pem`

Auto-generated TLS certificate and private key. Created on the first run of `grtr serve` or `grtr relay`. Valid for 10 years.

- `cert.pem` — 0644 (readable by all, contains only the public certificate)
- `key.pem` — 0600 (readable only by the file owner)

**To regenerate the cert** (e.g., if it gets corrupted):
```bash
rm ~/.grtr/cert.pem ~/.grtr/key.pem
grtr serve <nickname>   # generates a fresh cert on startup
```

---

## Troubleshooting

### Transfer fails with `ECONNREFUSED`

**What it means:** The sender found (or guessed) an IP and port, but nothing is listening there.

**Checklist:**
1. Is `grtr serve` running on the receiver? Check with `grtr list` — if the IP is there, the machine should be serving.
2. Is the port correct? The receiver might be on a different port. Run `grtr serve` on the receiver again to re-register.
3. On Windows: open Windows Firewall → Allow an app → add Node.js for private networks.
4. Is there a software firewall on the receiver? Run `sudo ufw allow 5050` (Linux) or check the macOS firewall in System Settings.

---

### `401 Unauthorized` error

**What it means:** The sender's token doesn't match the receiver's token.

**Fix:**
```bash
# Check the token on both machines:
grtr token      # run on sender AND receiver — they must match

# If they don't match, reset all machines to the same token:
# Step 1: generate a new token on one machine:
grtr token rotate
# Step 2: copy it to all other machines:
grtr token set <new-token>
```

---

### Device not found during LAN scan

**What it means:** grtr scanned the whole subnet and found nothing with that nickname.

**Common causes:**

| Cause | Fix |
|---|---|
| Receiver not running | Run `grtr serve <nickname>` on the target machine |
| Receiver on different VLAN | Use WAN relay mode, or connect both to the same VLAN |
| Receiver using non-default port and not yet cached | Run `grtr serve` once on the receiver to register the port |
| Wrong network adapter being scanned | Disconnect from VPN or Docker networks temporarily |

---

### Clipboard fails on Linux

```bash
sudo apt install xclip       # Debian/Ubuntu/Mint
sudo dnf install xclip       # Fedora/RHEL
sudo pacman -S xclip         # Arch Linux
sudo zypper install xclip    # openSUSE
```

On Wayland, you may need the `xwayland` compatibility layer active. Alternatively, install `xsel` as a fallback (`sudo apt install xsel`).

---

### Port already in use

```
✖ Port 5050 is already in use. Set a different port with: grtr port <number>
```

Something else on your machine is using port 5050. Either:

```bash
# Option A: use a different port just this session
grtr serve mypc --port 8443

# Option B: permanently change the default port
grtr port 8443
grtr serve mypc
```

To find what's using port 5050:
```bash
# Linux/macOS:
lsof -i :5050

# Windows:
netstat -ano | findstr :5050
```

---

### WAN relay connection refused

**Checklist:**
1. Is the relay running? SSH into the relay machine and run `grtr relay`.
2. Is the port open? Check the cloud firewall/security group rules for the relay port (default 9090).
3. Is the URL correct? Run `grtr newapi https://your-relay.com:9090` and verify.
4. Do all machines (relay, sender, receiver) have the same token?

---

### Transfer is slow

- LAN transfers depend on your network hardware. On a gigabit LAN, expect ~100–500 MB/s. On 100 Mbps, expect ~10–50 MB/s.
- For folders, compression (level 9) happens before transfer. Very large folders may take time to zip before the progress bar appears.
- WAN transfers are limited by the upload bandwidth of the sender and the download bandwidth of the relay/receiver.

---

## Development

### Setup

```bash
git clone https://github.com/kishore-144/grtr.git
cd grtr
npm install
npm link           # makes `grtr` available globally from this source folder
```

### Running tests

```bash
npm run tests-ci   # run all tests once (used in CI)
npm run tests      # run in watch mode (re-runs on file save)
npm run coverage   # generate a coverage report in ./coverage/
```

All 26 tests should pass. The test suite covers:

| Module | What's tested |
|---|---|
| `config.js` | Read/write defaults, mode, API, token, port |
| `nickname.js` | Register, lookup, list, forget, backward compat |
| `server.js` | HTTPS endpoints: `/whoami`, `/upload`, `/request` |
| `sender.js` | Path validation, LAN send, upload failure, discovery, virtual adapter filtering |
| `receiver.js` | Output messages |
| `index.js` | All exports are functions, help text |

### Project structure

```
grtr/
├── src/
│   ├── cli.js                 Entry point (Commander.js commands)
│   ├── index.js               Programmatic API exports
│   └── core/
│       ├── cert.js            TLS cert generation + caching
│       ├── config.js          ~/.grtr.json management
│       ├── nickname.js        ~/.grtr-nicknames.json management
│       ├── server.js          HTTPS receiver (Express)
│       ├── sender.js          File sending, discovery, WAN send
│       ├── relay.js           WSS WAN relay server
│       └── receiver.js        Informational stub
├── tests/
│   ├── index.test.js
│   └── core/
│       ├── config.test.js
│       ├── nickname.test.js
│       ├── server.test.js
│       ├── sender.test.js
│       └── receiver.test.js
└── package.json
```

---

## Technology Stack

| Library | Version | Role |
|---|---|---|
| **Node.js** | 18+ | Runtime |
| **Express** | ^4.19 | HTTPS receiver server |
| **https** (built-in) | — | TLS server wrapping Express |
| **selfsigned** | ^1.x | Auto-generate self-signed TLS certificates |
| **Axios** | ^1.6 | HTTPS client for file uploads and discovery |
| **ws** | ^8.17 | WebSocket library for WAN relay |
| **Archiver** | ^7.0 | Zip compression (level 9) for folder sends |
| **extract-zip** | ^2.0 | Auto-unzip received folders |
| **Multer** | ^2.0 | Multipart file upload handling |
| **Commander.js** | ^11.1 | CLI argument and command parsing |
| **Chalk** | ^5.3 | Terminal colour output |

---

## License

MIT — free to use, modify, and distribute in personal and commercial projects.

---

## Author

**Kishore B**
GitHub: [kishore-144](https://github.com/kishore-144)

---

<p align="center">
  <b>No IPs. No cloud. No fuss. Encrypted by default.</b><br/>
  <i>Built for developers and IT teams who value simplicity and security.</i>
</p>
