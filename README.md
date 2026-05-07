<h1 align="center">🚀 grtr — Instant File & Folder Sharing CLI</h1>

<p align="center">
  <b>Fast, local-first file transfer for developers. No IPs. No cloud. Just nicknames.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.0.1-blue.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/build-passing-brightgreen.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/license-MIT-yellow.svg?style=flat-square" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-orange.svg?style=flat-square" />
</p>

---

## What is grtr?

**grtr** (short for *Greater*) is a terminal tool that lets you send files and folders between computers on the same network — without typing a single IP address.

You give each device a nickname. Then you just do:

```
grtr serve laptop          ← on the receiving machine
grtr send laptop ./report.pdf  ← on the sending machine
```

That's it. Think of it as **AirDrop for your terminal**, built for developers.

---

## Install

```bash
npm install -g grtr
```

Or try it locally without installing:

```bash
git clone https://github.com/kishore-144/grtr.git
cd grtr
npm install
npm link
```

---

## Quick Start

**On the machine that will receive files:**

```bash
grtr serve mypc
```

You'll see:
```
Registered nickname mypc at 192.168.1.10
🌐 Serving as 'mypc' on port 5050
```

**On the machine that will send files:**

```bash
grtr send mypc ./Documents/report.pdf
```

You'll see a live progress bar, and the file appears on the receiver instantly.

---

## All Commands

### `grtr serve <nickname> [folder] [--confirm]`

Start your device as a receiver under a nickname.

```bash
grtr serve mypc                        # save received files to current folder
grtr serve mypc ~/Downloads            # save to a specific folder
grtr serve mypc ~/Downloads --confirm  # ask before accepting each transfer
```

- The nickname is saved automatically with your current IP. You only need to run `serve` once when you start working — the sender can discover you automatically after that.
- `--confirm` turns on a prompt so you can accept or reject each incoming file before it's saved.

---

### `grtr send <nickname> <path> [medium]`

Send a file or folder to a device by nickname.

```bash
grtr send mypc ./report.pdf        # send a single file
grtr send mypc ./project-folder    # send a whole folder (auto-zipped & unzipped)
grtr send mypc ./notes.txt lan     # explicitly specify LAN mode
```

**Folders:** grtr automatically zips the folder before sending and unzips it on the receiver side. You don't need to do anything manually.

**Progress bar:** You'll see a live progress bar during the transfer:
```
  [████████████░░░░░░░░] 60%  (12.3 MB / 20.5 MB)
```

---

### `grtr send <nickname1,nickname2> <path>` — Send to Multiple Devices

Separate nicknames with a comma to send to several devices at once.

```bash
grtr send laptop,desktop,server01 ./build.zip
```

All transfers run in parallel. You'll see a result summary at the end.

---

### `grtr clip <nickname>`

Send whatever text is currently in your clipboard to another device.

```bash
grtr clip mypc
```

The clipboard content is sent as a `.txt` file. Useful for copying terminal output, code snippets, or URLs between machines.

> **Linux users:** Requires `xclip` or `xsel`. Install with:
> ```bash
> sudo apt install xclip      # Debian / Ubuntu
> sudo dnf install xclip      # Fedora / RHEL
> ```
> macOS and Windows work out of the box.

---

### `grtr list`

Show all saved nicknames and their last-known IP addresses.

```bash
grtr list
```

Output:
```
NICKNAME            IP ADDRESS
────────────────────────────────
laptop              192.168.1.10
desktop             192.168.1.25
server01            10.0.0.5
```

---

### `grtr forget <nickname>`

Remove a saved nickname from local storage.

```bash
grtr forget server01
```

Useful when a machine is gone or its IP has permanently changed and you want a clean start.

---

### `grtr receive <nickname>`

Shows a reminder on how to prepare this device to receive files.

```bash
grtr receive mypc
```

---

### `grtr mode <lan|wan>`

Switch between LAN and WAN modes. LAN is the default.

```bash
grtr mode lan
grtr mode wan
```

---

### `grtr newapi <url>`

Set the relay API base URL used in WAN mode.

```bash
grtr newapi https://relay.example.com
```

---

## How Device Discovery Works

When you run `grtr send mypc ./file.txt`:

1. grtr checks `~/.grtr-nicknames.json` to see if `mypc` has a saved IP.
2. **If found** — it connects directly. Fast.
3. **If not found** — it scans your entire LAN subnet (e.g. `192.168.1.1–255`) using 120 parallel requests with a 250 ms timeout per host. It stops the moment it finds the device with the matching nickname.

The scan is designed to be fast: a typical LAN scan completes in under 3 seconds.

---

## Transfer Confirmation (--confirm)

When you start the receiver with `--confirm`, grtr will pause each incoming transfer and ask you in the terminal before saving anything:

```
📨 'report.pdf' (2.3 MB) from alice-macbook — Accept? [y/N]
```

- Type `y` and press Enter to accept.
- Press Enter (or wait 25 seconds) to reject.
- The sender is held in a waiting state during this time.

This is useful on shared networks where you want control over what gets saved.

---

## Configuration Files

grtr stores everything locally — no accounts, no cloud.

| File | Purpose |
|---|---|
| `~/.grtr.json` | Mode setting (`lan`/`wan`) and relay API URL |
| `~/.grtr-nicknames.json` | Nickname → IP address mappings |

---

## Troubleshooting

**Transfer fails with `ECONNREFUSED`**
- Make sure the receiver is running (`grtr serve`)
- Both devices must be on the same network
- On Windows: allow Node.js through the firewall

**Device not found during scan**
- Run `grtr serve <nickname>` on the receiver first to register its IP
- Make sure the receiver's firewall allows port 5050

**Clipboard doesn't work on Linux**
- Install `xclip`: `sudo apt install xclip`
- On Wayland, `xclip` may require the `xwayland` compatibility layer

---

## Technology Stack

| Tool | Used for |
|---|---|
| Node.js (v18+) | Runtime |
| Express | Receiver HTTP server |
| Axios | File transfer HTTP client |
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
npm link              # makes `grtr` available globally
npm run tests-ci      # run the test suite
npm run coverage      # generate coverage report
```

---

## License

MIT — free to use, modify, and distribute.

---

<p align="center">
  <b>Built by developers, for developers. Simple. Fast. No cloud required.</b>
</p>
