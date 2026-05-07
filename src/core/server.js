import https from "https";
import express from "express";
import fs from "fs";
import path from "path";
import os from "os";
import readline from "readline";
import chalk from "chalk";
import multer from "multer";
import extract from "extract-zip";
import { WebSocket } from "ws";
import { getCert } from "./cert.js";
import { getConfig, getPort } from "./config.js";
import { registerNickname } from "./nickname.js";

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1048576).toFixed(1)} MB`;
}

// Prompts the receiver in their terminal before accepting a file.
// Returns true = accept, false = reject.
// Auto-rejects after 25 s if no response.
async function askConfirmation(senderHostname, filename, size) {
    if (!process.stdin.isTTY) {
        console.log(chalk.yellow("⚠ Non-interactive terminal — transfer auto-accepted."));
        return true;
    }
    return new Promise((resolve) => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });
        const timer = setTimeout(() => {
            rl.close();
            process.stdout.write("\n");
            console.log(chalk.yellow("⏱ No response — transfer auto-rejected."));
            resolve(false);
        }, 25000);

        rl.question(
            chalk.cyan(
                `\n📨 '${filename}' (${formatBytes(size)}) from ${senderHostname} — Accept? [y/N] `
            ),
            (answer) => {
                clearTimeout(timer);
                rl.close();
                resolve(answer.trim().toLowerCase() === "y");
            }
        );
    });
}

// Maintain a persistent WebSocket connection to the WAN relay.
// Auto-reconnects on disconnect.
function connectToRelay(nickname, resolvedOutput, relayUrl, token) {
    const ws = new WebSocket(relayUrl, { rejectUnauthorized: false });
    let writeStream = null;
    let currentFilename = null;

    ws.on("open", () => {
        ws.send(JSON.stringify({ type: "register", nickname, token }));
        console.log(chalk.cyan(`☁️  Connected to relay: ${relayUrl}`));
    });

    ws.on("message", (data, isBinary) => {
        if (isBinary) {
            if (writeStream) writeStream.write(data);
            return;
        }
        let msg;
        try {
            msg = JSON.parse(data.toString());
        } catch {
            return;
        }

        if (msg.type === "incoming") {
            currentFilename = msg.filename;
            const dest = path.join(resolvedOutput, msg.filename);
            writeStream = fs.createWriteStream(dest);
            writeStream.on("error", (err) =>
                console.log(chalk.redBright(`✖ Failed to save: ${err.message}`))
            );
            ws.send(JSON.stringify({ type: "ready" }));
            console.log(chalk.gray(`  ↙ Receiving (WAN): '${msg.filename}'...`));
        } else if (msg.type === "done") {
            if (writeStream) {
                writeStream.end();
                writeStream = null;
                console.log(chalk.green(`✅ Received (WAN): ${currentFilename}`));
                currentFilename = null;
            }
        } else if (msg.type === "error") {
            console.log(chalk.redBright(`✖ Relay: ${msg.message}`));
            if (writeStream) {
                writeStream.destroy();
                writeStream = null;
            }
        }
    });

    ws.on("close", () => {
        if (writeStream) {
            writeStream.destroy();
            writeStream = null;
        }
        console.log(chalk.gray("  Relay disconnected — reconnecting in 5 s..."));
        setTimeout(() => connectToRelay(nickname, resolvedOutput, relayUrl, token), 5000);
    });

    ws.on("error", (err) => {
        console.log(chalk.yellow(`⚠ Relay error: ${err.message}`));
    });

    return ws;
}

// ---------------------------------------------------------------------------
// startServer
// ---------------------------------------------------------------------------

export function startServer(
    nickname,
    outputDir = process.cwd(),
    { confirm = false, token = null, port } = {}
) {
    // Resolve port: explicit option → config default → 5050
    const listenPort = port ?? getPort();
    const resolvedOutput = path.resolve(outputDir);
    const upload = multer({ dest: os.tmpdir() });
    const app = express();

    // ── Auth middleware ──────────────────────────────────────────────────────
    // Applied to all routes when a token is configured.
    // Tests call startServer("prod") with no token → auth is skipped entirely.
    if (token !== null) {
        app.use((req, res, next) => {
            if (req.headers["x-grtr-token"] !== token) {
                return res.status(401).json({ error: "Unauthorized" });
            }
            next();
        });
    }

    // ── Pre-flight confirmation ──────────────────────────────────────────────
    // Always registered. Returns 404 when confirm mode is off → sender treats
    // this as "no confirmation required" and proceeds with the upload.
    app.post("/request", express.json(), async (req, res, next) => {
        if (!confirm) {
            return res.status(404).json({ error: "confirm not enabled" });
        }
        try {
            const {
                senderHostname = "unknown",
                filename = "file",
                size = 0,
            } = req.body ?? {};
            const accepted = await askConfirmation(senderHostname, filename, size);
            res.json({ accepted });
        } catch (err) {
            next(err);
        }
    });

    // ── File upload ──────────────────────────────────────────────────────────
    app.post("/upload", upload.single("file"), async (req, res, next) => {
        try {
            const file = req.file;
            const isFolder = req.headers["x-grtr-is-folder"] === "true";
            const dest = path.join(resolvedOutput, file.originalname);

            // Move temp file → output dir.
            // fs.renameSync throws EXDEV when src/dest are on different filesystems
            // (e.g. tmpfs /tmp vs ext4 /home). Copy + delete as fallback.
            try {
                fs.renameSync(file.path, dest);
            } catch (err) {
                if (err.code === "EXDEV") {
                    fs.copyFileSync(file.path, dest);
                    fs.unlinkSync(file.path);
                } else {
                    throw err;
                }
            }

            if (isFolder && dest.endsWith(".zip")) {
                try {
                    const folderName = path.basename(dest, ".zip");
                    await extract(dest, {
                        dir: path.resolve(path.join(resolvedOutput, folderName)),
                    });
                    fs.unlinkSync(dest);
                    console.log(chalk.green(`✅ Received folder: ${folderName}/`));
                } catch (unzipErr) {
                    console.log(
                        chalk.yellow(
                            `⚠ Received ${file.originalname} (auto-unzip failed: ${unzipErr.message})`
                        )
                    );
                }
            } else {
                console.log(chalk.green(`✅ Received: ${file.originalname}`));
            }

            res.send("File received successfully");
        } catch (err) {
            next(err);
        }
    });

    // ── Discovery ────────────────────────────────────────────────────────────
    app.get("/whoami", (req, res) => {
        const remoteIp =
            req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        const cleanIp = remoteIp.replace(/^::ffff:/, "");
        res.json({ nickname, ip: cleanIp });
    });

    // ── Express 4.x error handler (4-arg required) ───────────────────────────
    app.use((err, req, res, next) => {
        console.error(chalk.redBright("✖ Server error: ") + chalk.gray(err.message));
        if (!res.headersSent) res.status(500).send("Internal server error");
    });

    // ── HTTPS server ─────────────────────────────────────────────────────────
    const { cert, key } = getCert();
    const server = https.createServer({ cert, key }, app);

    server.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
            console.error(
                chalk.redBright(
                    `✖ Port ${listenPort} is already in use. ` +
                        `Set a different port with: grtr port <number>`
                )
            );
            process.exit(1);
        }
        throw err;
    });

    server.listen(listenPort, "0.0.0.0", () => {
        registerNickname(nickname, listenPort);
        console.log(chalk.cyan(`🌐 Serving as '${nickname}' on port ${listenPort} (HTTPS)`));

        if (resolvedOutput !== path.resolve(process.cwd())) {
            console.log(chalk.gray(`📁 Saving files to: ${resolvedOutput}`));
        }
        if (token) {
            console.log(chalk.gray("🔑 Token authentication: enabled"));
        } else {
            console.log(chalk.yellow("⚠ No token set — run: grtr token rotate"));
        }
        if (confirm) {
            console.log(chalk.yellow("🔒 Confirm mode: you will be prompted before each transfer."));
        }

        // ── WAN relay connection ─────────────────────────────────────────────
        const { mode, api } = getConfig();
        if (mode === "wan" && api && !api.includes("example.com")) {
            const relayUrl = api.replace(/^http(s?):\/\//, (_, s) =>
                s ? "wss://" : "ws://"
            );
            connectToRelay(nickname, resolvedOutput, relayUrl, token);
        }
    });

    return { app, server };
}
