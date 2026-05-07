import express from "express";
import fs from "fs";
import path from "path";
import os from "os";
import readline from "readline";
import chalk from "chalk";
import multer from "multer";
import extract from "extract-zip";
import { registerNickname } from "./nickname.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1048576).toFixed(1)} MB`;
}

// Prompts the receiver in their terminal. Returns true = accept, false = reject.
// Auto-rejects after 25 s with no input.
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

// ---------------------------------------------------------------------------
// startServer
// ---------------------------------------------------------------------------

export function startServer(nickname, outputDir = process.cwd(), { confirm = false } = {}) {
    const upload = multer({ dest: os.tmpdir() });
    const resolvedOutput = path.resolve(outputDir);
    const app = express();
    const port = 5050;

    // Pre-flight: sender asks "is the receiver ready and willing?"
    // Returns 404 when confirm mode is off so the sender falls back to no-confirm.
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

    // File upload handler
    app.post("/upload", upload.single("file"), async (req, res, next) => {
        try {
            const file = req.file;
            const isFolder = req.headers["x-grtr-is-folder"] === "true";
            const dest = path.join(resolvedOutput, file.originalname);

            // Move temp file → output directory.
            // fs.renameSync fails with EXDEV when src and dest are on different
            // filesystems (e.g. /tmp on tmpfs, ~/Downloads on ext4). Fall back
            // to a copy + delete in that case.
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

            // Auto-unzip folders sent by grtr (indicated by the x-grtr-is-folder header)
            if (isFolder && dest.endsWith(".zip")) {
                try {
                    const folderName = path.basename(dest, ".zip");
                    const extractDir = path.resolve(path.join(resolvedOutput, folderName));
                    await extract(dest, { dir: extractDir });
                    fs.unlinkSync(dest);
                    console.log(chalk.green(`✅ Received folder: ${folderName}/`));
                } catch (unzipErr) {
                    // Keep the zip if unzip fails rather than losing data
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

    // Device discovery — sender calls this to match nicknames on the subnet
    app.get("/whoami", (req, res) => {
        const remoteIp =
            req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        const cleanIp = remoteIp.replace(/^::ffff:/, "");
        res.json({ nickname, ip: cleanIp });
    });

    // Express 4.x error handler (must be 4-arg)
    app.use((err, req, res, next) => {
        console.error(chalk.redBright("✖ Server error: ") + chalk.gray(err.message));
        if (!res.headersSent) res.status(500).send("Internal server error");
    });

    const server = app.listen(port, "0.0.0.0", () => {
        registerNickname(nickname);
        console.log(chalk.cyan(`🌐 Serving as '${nickname}' on port ${port}`));
        if (resolvedOutput !== path.resolve(process.cwd())) {
            console.log(chalk.gray(`📁 Saving files to: ${resolvedOutput}`));
        }
        if (confirm) {
            console.log(
                chalk.yellow(
                    "🔒 Confirm mode: you will be prompted before each transfer."
                )
            );
        }
    });

    return { app, server };
}
