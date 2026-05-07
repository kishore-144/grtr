// network-transfer.js
import fs from "fs";
import path from "path";
import https from "https";
import { execFileSync } from "child_process";
import axios from "axios";
import FormData from "form-data";
import chalk from "chalk";
import { WebSocket } from "ws";
import { getNicknameEntry } from "./nickname.js";
import { getToken, getMode, getConfig } from "./config.js";
import archiver from "archiver";
import os from "os";

// ---------------------------------------------------------------------------
// Module-level HTTPS agent
// Self-signed certs are used; token provides authentication.
// Created once to allow socket pool reuse across requests.
// ---------------------------------------------------------------------------

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
}

// Sends a pre-flight to /request.
// Returns: true (accepted), false (declined), null (404 = no confirm mode → proceed)
async function sendPreflight(ip, port, filePath, fileSize, token) {
    const headers = token ? { "x-grtr-token": token } : {};
    try {
        const res = await axios.post(
            `https://${ip}:${port}/request`,
            {
                senderHostname: os.hostname(),
                filename: path.basename(filePath),
                size: fileSize,
            },
            { timeout: 35000, httpsAgent, headers }
        );
        return res.data?.accepted ?? null;
    } catch (err) {
        if (err.response?.status === 404) return null; // no confirm mode — proceed
        throw err;
    }
}

// ---------------------------------------------------------------------------
// sendFile
// ---------------------------------------------------------------------------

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

    const token = getToken();

    // ── Resolve target IP + port ─────────────────────────────────────────────
    let entry = getNicknameEntry(nickname);
    let ip = entry?.ip ?? null;
    let port = entry?.port ?? 5050;

    if (!ip) {
        console.log(chalk.cyan(`🔍 Searching for '${nickname}' on local network...`));
        ip = await discoverDevice(nickname, token);
        if (!ip) {
            console.log(
                chalk.redBright(`✖ Could not locate '${nickname}' on your network.`)
            );
            return;
        }
        port = 5050; // discovery always scans the default port
    }

    // ── WAN mode ─────────────────────────────────────────────────────────────
    if (getMode() === "wan") {
        const stat = fs.statSync(targetPath);
        let fileToSend = targetPath;
        if (stat.isDirectory()) {
            const zipPath = `${targetPath}.zip`;
            console.log(chalk.gray("📦 Compressing folder before transfer..."));
            try {
                await zipFolder(targetPath, zipPath);
                fileToSend = zipPath;
            } catch (err) {
                console.log(chalk.redBright("✖ Compression failed: ") + chalk.gray(err.message));
                return;
            }
        }
        try {
            await sendFileWAN(nickname, fileToSend, stat, { showProgress, token });
        } finally {
            if (stat.isDirectory() && fileToSend.endsWith(".zip")) {
                try { fs.unlinkSync(fileToSend); } catch {}
            }
        }
        return;
    }

    // ── LAN mode ─────────────────────────────────────────────────────────────
    const stat = fs.statSync(targetPath);
    let fileToSend = targetPath;

    if (stat.isDirectory()) {
        const zipPath = `${targetPath}.zip`;
        console.log(chalk.gray("📦 Compressing folder before transfer..."));
        try {
            await zipFolder(targetPath, zipPath);
            fileToSend = zipPath;
        } catch (err) {
            console.log(chalk.redBright("✖ Compression failed: ") + chalk.gray(err.message));
            return;
        }
    }

    const fileSize = fs.statSync(fileToSend).size;

    // ── Pre-flight ────────────────────────────────────────────────────────────
    let preflightResult;
    try {
        preflightResult = await sendPreflight(ip, port, fileToSend, fileSize, token);
    } catch (err) {
        console.log(chalk.redBright("✖ Could not reach receiver: ") + chalk.gray(err.message));
        if (stat.isDirectory()) { try { fs.unlinkSync(fileToSend); } catch {} }
        return;
    }

    if (preflightResult === false) {
        console.log(chalk.yellow("⚠ Transfer declined by receiver."));
        if (stat.isDirectory()) { try { fs.unlinkSync(fileToSend); } catch {} }
        return;
    }

    // ── Build multipart form ──────────────────────────────────────────────────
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
        ...(token ? { "x-grtr-token": token } : {}),
    };

    console.log(
        chalk.yellow(
            `📤 Transferring '${path.basename(fileToSend)}' to ${nickname} (${ip}:${port})...`
        )
    );

    try {
        await axios.post(`https://${ip}:${port}/upload`, form, {
            headers,
            httpsAgent,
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
        console.log(chalk.redBright("✖ Transfer failed: ") + chalk.gray(err.message));
    } finally {
        if (stat.isDirectory() && fileToSend.endsWith(".zip")) {
            try { fs.unlinkSync(fileToSend); } catch {}
        }
    }
}

// ---------------------------------------------------------------------------
// sendFileWAN — stream a file to a remote device via the WSS relay
// ---------------------------------------------------------------------------

async function sendFileWAN(nickname, filePath, stat, { showProgress = true, token = null } = {}) {
    const { api } = getConfig();
    if (!api || api.includes("example.com")) {
        console.log(chalk.redBright("✖ No relay URL configured. Run: grtr newapi <url>"));
        return;
    }
    const relayUrl = api.replace(/^http(s?):\/\//, (_, s) => (s ? "wss://" : "ws://"));
    const fileSize = fs.statSync(filePath).size;

    return new Promise((resolve) => {
        const ws = new WebSocket(relayUrl, { rejectUnauthorized: false });

        ws.on("open", () => {
            ws.send(
                JSON.stringify({
                    type: "send",
                    target: nickname,
                    filename: path.basename(filePath),
                    size: fileSize,
                    token,
                    senderHostname: os.hostname(),
                })
            );
        });

        ws.on("message", async (data) => {
            let msg;
            try { msg = JSON.parse(data.toString()); } catch { return; }

            if (msg.type === "go") {
                // Stream file in 64 KB chunks; for await keeps backpressure simple
                const stream = fs.createReadStream(filePath, {
                    highWaterMark: 64 * 1024,
                });
                let sent = 0;
                for await (const chunk of stream) {
                    ws.send(chunk);
                    sent += chunk.byteLength;
                    if (showProgress) {
                        const pct = Math.min(100, Math.round((sent / fileSize) * 100));
                        const filled = Math.round(pct / 5);
                        process.stdout.write(
                            `\r  [${
                                "█".repeat(filled) + "░".repeat(20 - filled)
                            }] ${pct}%  (${formatBytes(sent)} / ${formatBytes(fileSize)})  `
                        );
                    }
                }
                if (showProgress) process.stdout.write("\n");
            } else if (msg.type === "done") {
                console.log(chalk.greenBright("✅ WAN transfer completed!"));
                ws.close();
                resolve();
            } else if (msg.type === "error") {
                console.log(chalk.redBright(`✖ WAN transfer failed: ${msg.message}`));
                ws.close();
                resolve();
            }
        });

        ws.on("error", (err) => {
            console.log(chalk.redBright("✖ WAN connection error: ") + chalk.gray(err.message));
            resolve();
        });

        ws.on("close", () => resolve());
    });
}

// ---------------------------------------------------------------------------
// sendToMany — parallel multi-device send
// ---------------------------------------------------------------------------

export async function sendToMany(nicknames, targetPath, medium) {
    console.log(chalk.cyan(`📡 Sending to ${nicknames.length} device(s) in parallel...`));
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
// sendClipboard — read system clipboard and send as .txt file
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
            try {
                text = execFileSync("xclip", ["-selection", "clipboard", "-o"], {
                    encoding: "utf8",
                });
            } catch {
                text = execFileSync("xsel", ["--clipboard", "--output"], {
                    encoding: "utf8",
                });
            }
        }
    } catch (err) {
        console.log(chalk.redBright("✖ Could not read clipboard: ") + chalk.gray(err.message));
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
        chalk.gray(`📋 Clipboard (${formatBytes(Buffer.byteLength(text, "utf8"))}) saved to temp file.`)
    );

    try {
        await sendFile(nickname, tmpFile);
    } finally {
        try { fs.unlinkSync(tmpFile); } catch {}
    }
}

/* ---------------------------------------------------------------------------
   discoverDevice — concurrent subnet scan with worker pool
   --------------------------------------------------------------------------- */

export async function discoverDevice(nickname, token = null) {
    const interfaces = os.networkInterfaces();

    console.log(chalk.gray("🔧 Gathering network interfaces..."));

    const virtualPattern =
        /(vEthernet|virtual|hyper-v|wsl|docker|vmware|loopback|tunnel|isatap|pontoon)/i;

    let candidates = Object.entries(interfaces)
        .flatMap(([name, addrs]) =>
            (addrs || []).map((addr) => ({ name, addr }))
        )
        .filter(
            ({ name, addr }) =>
                addr && addr.family === "IPv4" && !addr.internal && !virtualPattern.test(name)
        );

    if (candidates.length === 0) {
        candidates = Object.entries(interfaces)
            .flatMap(([name, addrs]) =>
                (addrs || []).map((addr) => ({ name, addr }))
            )
            .filter(({ addr }) => addr && addr.family === "IPv4" && !addr.internal);
    }

    const subnets = [
        ...new Set(
            candidates
                .map((c) =>
                    c.addr.address ? c.addr.address.split(".").slice(0, 3).join(".") : null
                )
                .filter(Boolean)
        ),
    ];

    if (subnets.length === 0) {
        console.log(chalk.redBright("✖ No valid network interface found."));
        return null;
    }

    console.log(chalk.cyan(`🔎 Will scan subnets: ${subnets.join(", ")}`));

    const CONCURRENCY = 120;
    const TIMEOUT = 250;
    const PROGRESS_DOT_EVERY = 50;
    const scanHeaders = token ? { "x-grtr-token": token } : {};

    const queue = [];
    for (const subnet of subnets) {
        for (let i = 1; i <= 255; i++) queue.push(`${subnet}.${i}`);
    }

    console.log(
        chalk.gray(`🔎 Scanning ${queue.length} addresses with concurrency ${CONCURRENCY}...`)
    );

    let foundIP = null;
    let aborted = false;
    let progressCounter = 0;

    const scanIp = async (ip) => {
        if (aborted) return null;
        try {
            const resp = await axios.get(`https://${ip}:5050/whoami`, {
                timeout: TIMEOUT,
                httpsAgent,
                headers: scanHeaders,
            });
            if (resp?.data?.nickname === nickname) {
                foundIP = ip;
                aborted = true;
                console.log(chalk.greenBright(`\n✅ Device '${nickname}' found at ${ip}`));
                return ip;
            }
        } catch {
            // expected — most hosts won't respond
        } finally {
            progressCounter++;
            if (progressCounter % PROGRESS_DOT_EVERY === 0)
                process.stdout.write(chalk.gray("."));
        }
        return null;
    };

    const workers = new Array(CONCURRENCY).fill(null).map(async () => {
        while (!aborted) {
            const ip = queue.shift();
            if (!ip) break;
            await scanIp(ip);
        }
    });

    await Promise.all(workers);

    if (!foundIP) {
        console.log("\n" + chalk.redBright("✖ No response from devices on scanned subnets."));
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
