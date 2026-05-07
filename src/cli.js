#!/usr/bin/env node

import { createRequire } from "module";
import { Command } from "commander";
import chalk from "chalk";
import { setMode, setAPI } from "./core/config.js";
import { startServer } from "./core/server.js";
import { sendFile, sendToMany, sendClipboard } from "./core/sender.js";
import { receiveFile } from "./core/receiver.js";
import { listNicknames, forgetNickname } from "./core/nickname.js";

const require = createRequire(import.meta.url);
const { version } = require("../package.json");

const program = new Command();
program
    .name("grtr")
    .description("Instant file/folder transfer CLI using nicknames")
    .version(version);

// Start the receiver server
program
    .command("serve <nickname> [outputDir]")
    .description("Serve your device under a nickname, optionally saving to a custom folder")
    .option("--confirm", "Prompt before accepting each incoming transfer")
    .action((nickname, outputDir, options) => {
        startServer(nickname, outputDir, { confirm: options.confirm ?? false });
    });

// Send file or folder — comma-separate nicknames for multi-device broadcast
program
    .command("send <nickname> <path> [medium]")
    .description(
        "Send a file or folder to a nickname. " +
            "Use comma-separated nicknames to send to multiple devices at once."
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

// Send clipboard contents
program
    .command("clip <nickname>")
    .description("Send your clipboard text to a nickname as a .txt file")
    .action((nickname) => {
        sendClipboard(nickname);
    });

// Receive mode (informational)
program
    .command("receive <nickname>")
    .description("Show how to prepare this device to receive files")
    .action((nickname) => {
        receiveFile(nickname);
    });

// List all saved nicknames
program
    .command("list")
    .description("List all saved nickname → IP mappings")
    .action(() => {
        listNicknames();
    });

// Remove a saved nickname
program
    .command("forget <nickname>")
    .description("Remove a saved nickname from local storage")
    .action((nickname) => {
        forgetNickname(nickname);
    });

// Switch LAN / WAN mode
program
    .command("mode <type>")
    .description("Switch between LAN or WAN mode")
    .action((type) => {
        setMode(type);
        console.log(chalk.green(`Mode set to: ${type}`));
    });

// Set relay API base URL (for WAN mode)
program
    .command("newapi <url>")
    .description("Set relay API base URL (used in WAN mode)")
    .action((url) => {
        setAPI(url);
    });

program.parse(process.argv);
