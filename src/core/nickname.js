import os from "os";
import fs from "fs";
import path from "path";
import chalk from "chalk";

const nickPath = path.join(
    process.env.HOME || process.env.USERPROFILE,
    ".grtr-nicknames.json"
);

// ---------------------------------------------------------------------------
// Internal helper — normalise old (string) and new ({ip,port}) storage formats
// ---------------------------------------------------------------------------

function parseEntry(val) {
    if (!val) return null;
    if (typeof val === "string") return { ip: val, port: 5050 };
    return val;
}

// ---------------------------------------------------------------------------
// Core CRUD
// ---------------------------------------------------------------------------

export function registerNickname(nickname, port = 5050) {
    const network = Object.values(os.networkInterfaces())
        .flat()
        .find((iface) => iface.family === "IPv4" && !iface.internal);
    const ip = network?.address;
    let nicks = {};
    if (fs.existsSync(nickPath))
        nicks = JSON.parse(fs.readFileSync(nickPath, "utf-8"));
    nicks[nickname] = { ip, port };
    fs.writeFileSync(nickPath, JSON.stringify(nicks, null, 2));
    console.log(`Registered nickname ${nickname} at ${ip}`);
}

// Returns just the IP string for backward compatibility
export function getNicknameIP(nickname) {
    const entry = getNicknameEntry(nickname);
    return entry?.ip ?? null;
}

// Returns { ip, port } — handles both storage formats
export function getNicknameEntry(nickname) {
    if (!fs.existsSync(nickPath)) return null;
    const nicks = JSON.parse(fs.readFileSync(nickPath, "utf-8"));
    return parseEntry(nicks[nickname]) ?? null;
}

// ---------------------------------------------------------------------------
// List / forget
// ---------------------------------------------------------------------------

export function listNicknames() {
    if (!fs.existsSync(nickPath)) {
        console.log(chalk.yellow("No saved nicknames."));
        return;
    }
    const nicks = JSON.parse(fs.readFileSync(nickPath, "utf-8"));
    const entries = Object.entries(nicks);
    if (entries.length === 0) {
        console.log(chalk.yellow("No saved nicknames."));
        return;
    }
    const maxLen = Math.max(8, ...entries.map(([k]) => k.length)) + 2;
    console.log(chalk.bold("NICKNAME".padEnd(maxLen) + "IP ADDRESS       PORT"));
    console.log("─".repeat(maxLen + 24));
    for (const [nick, raw] of entries) {
        const { ip, port } = parseEntry(raw);
        console.log(
            chalk.cyan(nick.padEnd(maxLen)) +
                chalk.white((ip ?? "unknown").padEnd(17)) +
                chalk.gray(String(port))
        );
    }
}

export function forgetNickname(nickname) {
    if (!fs.existsSync(nickPath)) {
        console.log(chalk.yellow("No nickname file found."));
        return;
    }
    const nicks = JSON.parse(fs.readFileSync(nickPath, "utf-8"));
    if (!(nickname in nicks)) {
        console.log(chalk.redBright(`✖ Nickname '${nickname}' not found.`));
        return;
    }
    delete nicks[nickname];
    fs.writeFileSync(nickPath, JSON.stringify(nicks, null, 2));
    console.log(chalk.green(`✔ Forgot '${nickname}'.`));
}
