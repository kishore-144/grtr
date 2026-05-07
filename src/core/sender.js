// network-transfer.js
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import axios from "axios";
import FormData from "form-data";
import chalk from "chalk";
import { getNicknameIP } from "./nickname.js";
import archiver from "archiver";
import os from "os";

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
}

// Sends a pre-flight request to check whether the receiver requires confirmation.
// Returns:
//   true  — receiver confirmed (confirm mode, user said yes)
//   false — receiver declined (confirm mode, user said no / timed out)
//   null  — receiver not in confirm mode (proceed without asking)
async function sendPreflight(ip, filePath, fileSize) {
    try {
        const res = await axios.post(
            `http://${ip}:5050/request`,
            {
                senderHostname: os.hostname(),
                filename: path.basename(filePath),
                size: fileSize,
            },
            { timeout: 35000 } // 25 s prompt + ~10 s network buffer
        );
        return res.data?.accepted ?? null;
    } catch (err) {
        if (err.response?.status === 404) return null; // no confirm mode — proceed
        throw err; // real network / server error — bubble up to sendFile
    }
}

// ---------------------------------------------------------------------------
// sendFile — send a file or folder to a device by nickname
// opts.showProgress controls whether an inline progress bar is rendered.
// Set to false when sending to multiple devices to avoid interleaved output.
// ---------------------------------------------------------------------------

/**
 * Public: sendFile
 * - nickname: device nickname to resolve on the network
 * - targetPath: file or folder to send
 * - medium: "lan" | "wan" (optional, reserved for future WAN routing)
 * - opts.showProgress: display an inline progress bar (default true)
 */
export async function sendFile(
    nickname,
    targetPath,
    medium,
    { showProgress = true } = {}
) {
    if (!fs.existsSync(targetPath)) {
        console.log(
            chalk.redBright(`✖ The specified path does not exist: ${targetPath}`)
        );
        console.log(chalk.gray("Please provide a valid file or folder path."));
        return;
    }

    let ip = getNicknameIP(nickname);

    if (!ip) {
        console.log(
            chalk.cyan(`🔍 Searching for '${nickname}' on local network...`)
        );
        ip = await discoverDevice(nickname, medium);
        if (!ip) {
            console.log(
                chalk.redBright(`✖ Could not locate '${nickname}' on your network.`)
            );
            return;
        }
    }

    const stat = fs.statSync(targetPath);
    let fileToSend = targetPath;

    if (stat.isDirectory()) {
        const zipPath = `${targetPath}.zip`;
        console.log(chalk.gray("📦 Compressing folder before transfer..."));
        try {
            await zipFolder(targetPath, zipPath);
            fileToSend = zipPath;
        } catch (err) {
            console.log(
                chalk.redBright("✖ Compression failed: ") + chalk.gray(err.message)
            );
            return;
        }
    }

    const fileSize = fs.statSync(fileToSend).size;

    // Pre-flight — let the receiver confirm or decline (no-op when confirm mode is off)
    let preflightResult;
    try {
        preflightResult = await sendPreflight(ip, fileToSend, fileSize);
    } catch (err) {
        console.log(
            chalk.redBright("✖ Could not reach receiver: ") + chalk.gray(err.message)
        );
        if (stat.isDirectory()) {
            try {
                fs.unlinkSync(fileToSend);
            } catch {}
        }
        return;
    }

    if (preflightResult === false) {
        console.log(chalk.yellow("⚠ Transfer declined by receiver."));
        if (stat.isDirectory()) {
            try {
                fs.unlinkSync(fileToSend);
            } catch {}
        }
        return;
    }

    // Build the multipart form — pass knownLength so getLengthSync() returns a
    // precise total, which lets axios populate onUploadProgress.total.
    const form = new FormData();
    form.append("file", fs.createReadStream(fileToSend), { knownLength: fileSize });

    let contentLength;
    try {
        contentLength = form.getLengthSync();
    } catch {
        contentLength = undefined;
    }

    const headers = {
        ...form.getHeaders(),
        "x-grtr-is-folder": stat.isDirectory() ? "true" : "false",
        ...(contentLength !== undefined ? { "content-length": contentLength } : {}),
    };

    console.log(
        chalk.yellow(
            `📤 Transferring '${path.basename(fileToSend)}' to ${nickname} (${ip})...`
        )
    );

    try {
        await axios.post(`http://${ip}:5050/upload`, form, {
            headers,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 1000000,
            ...(showProgress && {
                onUploadProgress: ({ loaded, total }) => {
                    if (total) {
                        const pct = Math.min(100, Math.round((loaded / total) * 100));
                        const filled = Math.round(pct / 5);
                        const bar = "█".repeat(filled) + "░".repeat(20 - filled);
                        process.stdout.write(
                            `\r  [${bar}] ${pct}%  (${formatBytes(loaded)} / ${formatBytes(total)})  `
                        );
                    } else {
                        process.stdout.write(`\r  Sent: ${formatBytes(loaded)}  `);
                    }
                },
            }),
        });
        if (showProgress) process.stdout.write("\n");
        console.log(chalk.greenBright("✅ Transfer completed successfully!"));
    } catch (err) {
        if (showProgress) process.stdout.write("\n");
        console.log(
            chalk.redBright("✖ Transfer failed: ") + chalk.gray(err.message)
        );
    } finally {
        // Clean up the temporary zip we created for a directory transfer
        if (stat.isDirectory() && fileToSend.endsWith(".zip")) {
            try {
                fs.unlinkSync(fileToSend);
            } catch {}
        }
    }
}

// ---------------------------------------------------------------------------
// sendToMany — send the same file/folder to multiple devices in parallel
// ---------------------------------------------------------------------------

export async function sendToMany(nicknames, targetPath, medium) {
    console.log(
        chalk.cyan(`📡 Sending to ${nicknames.length} device(s) in parallel...`)
    );
    // showProgress: false prevents interleaved \r progress lines across workers
    const results = await Promise.allSettled(
        nicknames.map((nick) =>
            sendFile(nick, targetPath, medium, { showProgress: false })
        )
    );
    results.forEach((result, i) => {
        if (result.status === "rejected") {
            console.log(
                chalk.redBright(`✖ ${nicknames[i]}: `) +
                    chalk.gray(result.reason?.message ?? "unknown error")
            );
        }
    });
}

// ---------------------------------------------------------------------------
// sendClipboard — read the system clipboard and send its text to a nickname
// ---------------------------------------------------------------------------

export async function sendClipboard(nickname) {
    let text;
    try {
        if (process.platform === "darwin") {
            text = execFileSync("pbpaste", [], { encoding: "utf8" });
        } else if (process.platform === "win32") {
            text = execFileSync(
                "powershell.exe",
                ["-NoProfile", "-Command", "Get-Clipboard"],
                { encoding: "utf8" }
            );
        } else {
            // Linux: try xclip (X11), fall back to xsel
            try {
                text = execFileSync(
                    "xclip",
                    ["-selection", "clipboard", "-o"],
                    { encoding: "utf8" }
                );
            } catch {
                text = execFileSync("xsel", ["--clipboard", "--output"], {
                    encoding: "utf8",
                });
            }
        }
    } catch (err) {
        console.log(
            chalk.redBright("✖ Could not read clipboard: ") + chalk.gray(err.message)
        );
        console.log(
            chalk.gray(
                "  On Linux, install xclip:  sudo apt install xclip\n" +
                    "                     or:  sudo dnf install xclip"
            )
        );
        return;
    }

    if (!text || !text.trim()) {
        console.log(chalk.yellow("⚠ Clipboard is empty."));
        return;
    }

    const tmpFile = path.join(os.tmpdir(), `grtr-clip-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, text, "utf8");
    console.log(
        chalk.gray(
            `📋 Clipboard content (${formatBytes(Buffer.byteLength(text, "utf8"))}) saved to temp file.`
        )
    );

    try {
        await sendFile(nickname, tmpFile);
    } finally {
        try {
            fs.unlinkSync(tmpFile);
        } catch {}
    }
}

/* ---------------------------------------------------------------------------
   discoverDevice
   - Scans all physical IPv4 subnets concurrently with a controlled concurrency limit.
   - Excludes common virtual adapters (Hyper-V, WSL, Docker, VMware, loopback).
   - Short-circuits on first matching nickname.
   --------------------------------------------------------------------------- */

export async function discoverDevice(nickname, medium) {
    const interfaces = os.networkInterfaces();

    console.log(chalk.gray("🔧 Gathering network interfaces..."));

    // Pattern to exclude known virtual/irrelevant adapters on Windows and other OSes
    const virtualPattern =
        /(vEthernet|virtual|hyper-v|wsl|docker|vmware|loopback|tunnel|isatap|pontoon)/i;

    // Build candidate interface list
    let candidates = Object.entries(interfaces)
        .flatMap(([name, addrs]) =>
            (addrs || []).map((addr) => ({ name, addr }))
        )
        .filter(
            ({ name, addr }) =>
                addr &&
                addr.family === "IPv4" &&
                !addr.internal &&
                // if medium is "lan" prefer LAN-like names; otherwise accept wifi/wlan too.
                !virtualPattern.test(name)
        );

    // If filtering removed everything (common on some setups), fall back to any non-internal IPv4
    if (candidates.length === 0) {
        candidates = Object.entries(interfaces)
            .flatMap(([name, addrs]) =>
                (addrs || []).map((addr) => ({ name, addr }))
            )
            .filter(
                ({ addr }) => addr && addr.family === "IPv4" && !addr.internal
            );
    }

    // Extract unique subnets (first 3 octets). Example: 192.168.1
    const subnets = [
        ...new Set(
            candidates
                .map((c) =>
                    c.addr.address
                        ? c.addr.address.split(".").slice(0, 3).join(".")
                        : null
                )
                .filter(Boolean)
        ),
    ];

    if (subnets.length === 0) {
        console.log(chalk.redBright("✖ No valid network interface found."));
        return null;
    }

    console.log(chalk.cyan(`🔎 Will scan subnets: ${subnets.join(", ")}`));

    // CONFIG: tune these values to balance speed vs resource usage
    const CONCURRENCY = 120; // max simultaneous requests across all subnets
    const TIMEOUT = 250; // ms per request
    const PROGRESS_DOT_EVERY = 50; // print a dot every N checks

    // Build flattened queue of IPs to scan across all subnets
    const queue = [];
    for (const subnet of subnets) {
        for (let i = 1; i <= 255; i++) {
            queue.push(`${subnet}.${i}`);
        }
    }

    console.log(
        chalk.gray(
            `🔎 Scanning ${queue.length} addresses with concurrency ${CONCURRENCY}...`
        )
    );

    let foundIP = null;
    let aborted = false;
    let progressCounter = 0;

    // Helper to scan a single IP for /whoami
    const scanIp = async (ip) => {
        if (aborted) return null;
        try {
            const resp = await axios.get(`http://${ip}:5050/whoami`, {
                timeout: TIMEOUT,
            });
            if (resp && resp.data && resp.data.nickname === nickname) {
                foundIP = ip;
                aborted = true;
                console.log(
                    chalk.greenBright(`\n✅ Device '${nickname}' found at ${ip}`)
                );
                return ip;
            }
        } catch {
            // ignore timeouts/failures silently (they're expected)
        } finally {
            progressCounter++;
            if (progressCounter % PROGRESS_DOT_EVERY === 0)
                process.stdout.write(chalk.gray("."));
        }
        return null;
    };

    // Worker pool — CONCURRENCY workers consuming the queue
    const workers = new Array(CONCURRENCY).fill(null).map(async () => {
        while (!aborted) {
            const ip = queue.shift();
            if (!ip) break;
            await scanIp(ip);
        }
    });

    // Wait for the workers to finish (or abort early)
    await Promise.all(workers);

    if (!foundIP) {
        console.log(
            "\n" +
                chalk.redBright(`✖ No response from devices on scanned subnets.`)
        );
        return null;
    }

    return foundIP;
}

/* ---------------------------------------------------------------------------
   zipFolder helper
   --------------------------------------------------------------------------- */
function zipFolder(src, dest) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(dest);
        const archive = archiver("zip", { zlib: { level: 9 } });

        output.on("close", resolve);
        output.on("end", () => resolve());
        archive.on("warning", (err) => {
            if (err.code === "ENOENT")
                console.log(chalk.yellow("⚠ Archive warning:"), err.message);
            else reject(err);
        });
        archive.on("error", reject);

        archive.pipe(output);
        archive.directory(src, false);
        archive.finalize();
    });
}
