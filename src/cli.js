#!/usr/bin/env node

import { createRequire } from "module";
import { spawn, execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { Command } from "commander";
import chalk from "chalk";
import {
    setMode,
    setAPI,
    getToken,
    setToken,
    generateToken,
    getPort,
    setPort,
} from "./core/config.js";
import { startServer } from "./core/server.js";
import { sendFile, sendToMany, sendClipboard } from "./core/sender.js";
import { receiveFile } from "./core/receiver.js";
import { listNicknames, forgetNickname } from "./core/nickname.js";
import { startRelay } from "./core/relay.js";

const require = createRequire(import.meta.url);
const { version } = require("../package.json");

const program = new Command();
program
    .name("grtr")
    .description("Instant file/folder transfer CLI using nicknames")
    .version(version);

// ---------------------------------------------------------------------------
// serve — start HTTPS receiver
// ---------------------------------------------------------------------------
program
    .command("serve <nickname> [outputDir]")
    .description("Start this device as a file receiver under a nickname")
    .option("--confirm", "Prompt before accepting each incoming transfer")
    .option("--daemon", "Run server in background (detached process)")
    .option("--port <number>", "Port to listen on (overrides grtr port setting)", (v) =>
        parseInt(v, 10)
    )
    .action((nickname, outputDir, options) => {
        if (options.daemon) {
            // Relaunch without --daemon so the child doesn't loop
            const args = process.argv.slice(2).filter((a) => a !== "--daemon");
            const child = spawn(process.execPath, [process.argv[1], ...args], {
                detached: true,
                stdio: "ignore",
                windowsHide: true,
            });
            child.unref();
            console.log(chalk.green(`✔ grtr server started in background. PID: ${child.pid}`));
            process.exit(0);
        }
        const token = getToken();
        startServer(nickname, outputDir, {
            confirm: options.confirm ?? false,
            token,
            port: options.port,
        });
    });

// ---------------------------------------------------------------------------
// send — transfer file/folder; comma-separate nicknames for broadcast
// ---------------------------------------------------------------------------
program
    .command("send <nickname> <path> [medium]")
    .description(
        "Send a file or folder to a nickname. " +
            "Comma-separate nicknames to send to multiple devices at once."
    )
    .action((nicknameArg, filePath, medium) => {
        const nicknames = nicknameArg
            .split(",")
            .map((n) => n.trim())
            .filter(Boolean);
        if (nicknames.length > 1) {
            sendToMany(nicknames, filePath, medium);
        } else {
            sendFile(nicknames[0], filePath, medium);
        }
    });

// ---------------------------------------------------------------------------
// clip — send clipboard contents as .txt
// ---------------------------------------------------------------------------
program
    .command("clip <nickname>")
    .description("Send your clipboard text to a nickname as a .txt file")
    .action((nickname) => {
        sendClipboard(nickname);
    });

// ---------------------------------------------------------------------------
// receive — informational stub
// ---------------------------------------------------------------------------
program
    .command("receive <nickname>")
    .description("Show how to prepare this device to receive files")
    .action((nickname) => {
        receiveFile(nickname);
    });

// ---------------------------------------------------------------------------
// list / forget — nickname management
// ---------------------------------------------------------------------------
program
    .command("list")
    .description("List all saved nickname → IP mappings")
    .action(() => listNicknames());

program
    .command("forget <nickname>")
    .description("Remove a saved nickname from local storage")
    .action((nickname) => forgetNickname(nickname));

// ---------------------------------------------------------------------------
// token — manage the shared authentication secret
// ---------------------------------------------------------------------------
const tokenCmd = program
    .command("token")
    .description("Manage the shared authentication token");

tokenCmd.action(() => {
    const t = getToken();
    if (t) {
        console.log(chalk.cyan(t));
    } else {
        console.log(chalk.yellow("No token set (open access). Run: grtr token rotate"));
    }
});

tokenCmd
    .command("rotate")
    .description("Generate and save a new random token")
    .action(() => {
        const t = generateToken();
        setToken(t);
        console.log(chalk.green("✔ New token saved:"));
        console.log(chalk.cyan(t));
        console.log(
            chalk.gray("Share this token with every device that needs to send/receive files.")
        );
    });

tokenCmd
    .command("set <value>")
    .description("Set a specific token value (for sharing between devices)")
    .action((value) => {
        setToken(value);
        console.log(chalk.green("✔ Token saved."));
    });

tokenCmd
    .command("clear")
    .description("Remove the token (disables authentication)")
    .action(() => {
        setToken(null);
        console.log(chalk.yellow("⚠ Token cleared — server is now open access."));
    });

// ---------------------------------------------------------------------------
// port — set the default server port
// ---------------------------------------------------------------------------
program
    .command("port <number>")
    .description("Set the default port for grtr server (default: 5050)")
    .action((number) => {
        const n = parseInt(number, 10);
        if (isNaN(n) || n < 1 || n > 65535) {
            console.log(chalk.redBright("✖ Invalid port. Must be 1–65535."));
            process.exit(1);
        }
        setPort(n);
        console.log(chalk.green(`✔ Default port set to ${n}`));
    });

// ---------------------------------------------------------------------------
// relay — start a WAN relay server
// ---------------------------------------------------------------------------
program
    .command("relay")
    .description("Start a WAN relay server so devices on different networks can exchange files")
    .option("--port <number>", "Port for the relay server", (v) => parseInt(v, 10), 9090)
    .action((options) => {
        const token = getToken();
        startRelay(options.port, { token });
    });

// ---------------------------------------------------------------------------
// install — generate an OS service file for auto-starting grtr on login
// ---------------------------------------------------------------------------
program
    .command("install <nickname> [outputDir]")
    .description("Generate an OS service file to auto-start grtr serve on login")
    .option("--port <number>", "Port to use in the service file", (v) => parseInt(v, 10))
    .action((nickname, outputDir, options) => {
        const execPath = process.execPath;
        const cliPath = process.argv[1];
        const portArg = options.port ? ` --port ${options.port}` : "";
        const dirArg = outputDir ? ` "${outputDir}"` : "";
        const baseArgs = `serve "${nickname}"${dirArg}${portArg}`;
        const platform = process.platform;
        const home = os.homedir();

        if (platform === "linux") {
            const serviceDir = path.join(home, ".config", "systemd", "user");
            fs.mkdirSync(serviceDir, { recursive: true });
            const serviceFile = path.join(serviceDir, "grtr.service");
            fs.writeFileSync(
                serviceFile,
                [
                    "[Unit]",
                    "Description=grtr file receiver",
                    "After=network.target",
                    "",
                    "[Service]",
                    `ExecStart=${execPath} ${cliPath} ${baseArgs}`,
                    "Restart=always",
                    "RestartSec=5",
                    "",
                    "[Install]",
                    "WantedBy=default.target",
                ].join("\n")
            );
            console.log(chalk.green(`✔ Service file: ${serviceFile}`));
            console.log(chalk.gray("Run these commands to enable it:"));
            console.log(chalk.cyan("  systemctl --user daemon-reload"));
            console.log(chalk.cyan("  systemctl --user enable --now grtr"));
        } else if (platform === "darwin") {
            const launchDir = path.join(home, "Library", "LaunchAgents");
            fs.mkdirSync(launchDir, { recursive: true });
            const plistFile = path.join(launchDir, "io.grtr.server.plist");
            const argNodes = [
                execPath,
                cliPath,
                "serve",
                nickname,
                ...(outputDir ? [outputDir] : []),
                ...(options.port ? ["--port", String(options.port)] : []),
            ]
                .map((a) => `\t\t<string>${a}</string>`)
                .join("\n");
            const grtrLogDir = path.join(home, ".grtr");
            fs.mkdirSync(grtrLogDir, { recursive: true });
            fs.writeFileSync(
                plistFile,
                `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key><string>io.grtr.server</string>
\t<key>ProgramArguments</key>
\t<array>
${argNodes}
\t</array>
\t<key>RunAtLoad</key><true/>
\t<key>KeepAlive</key><true/>
\t<key>StandardOutPath</key><string>${grtrLogDir}/grtr.log</string>
\t<key>StandardErrorPath</key><string>${grtrLogDir}/grtr.log</string>
</dict>
</plist>`
            );
            console.log(chalk.green(`✔ LaunchAgent: ${plistFile}`));
            console.log(chalk.gray("Load with:"));
            console.log(chalk.cyan(`  launchctl load ${plistFile}`));
        } else if (platform === "win32") {
            // schtasks /sc ONLOGON requires no admin and runs at every user login
            const taskName = `grtr-${nickname}`.slice(0, 200);
            const taskCmd = `"${execPath}" "${cliPath}" ${baseArgs}`;
            try {
                execFileSync("schtasks", [
                    "/create",
                    "/tn", taskName,
                    "/sc", "onlogon",
                    "/tr", taskCmd,
                    "/f",
                ]);
                console.log(chalk.green(`✔ Scheduled task '${taskName}' created.`));
                console.log(chalk.gray("grtr will start automatically at next login."));
            } catch (err) {
                console.log(chalk.redBright("✖ Failed to create scheduled task: ") + chalk.gray(err.message));
                console.log(chalk.gray(`  Manually run: schtasks /create /tn "${taskName}" /sc onlogon /tr ${taskCmd} /f`));
            }
        } else {
            console.log(chalk.yellow(`⚠ Auto-install not supported on platform: ${platform}`));
            console.log(chalk.gray(`  Manually add this to your startup configuration:`));
            console.log(chalk.cyan(`  ${execPath} ${cliPath} ${baseArgs}`));
        }
    });

// ---------------------------------------------------------------------------
// mode / newapi
// ---------------------------------------------------------------------------
program
    .command("mode <type>")
    .description("Switch between LAN or WAN mode")
    .action((type) => {
        setMode(type);
        console.log(chalk.green(`Mode set to: ${type}`));
    });

program
    .command("newapi <url>")
    .description("Set relay API base URL (used in WAN mode)")
    .action((url) => {
        setAPI(url);
        console.log(chalk.green(`✔ Relay API set to: ${url}`));
    });

program.parse(process.argv);
