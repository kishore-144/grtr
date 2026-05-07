import os from "os";
import fs from "fs";
import path from "path";
import chalk from "chalk";

const nickPath = path.join(
    process.env.HOME || process.env.USERPROFILE,
    ".grtr-nicknames.json"
);

export function registerNickname(nickname) {
    const network = Object.values(os.networkInterfaces())
        .flat()
        .find((iface) => iface.family === "IPv4" && !iface.internal);
    const ip = network?.address;
    let nicks = {};
    if (fs.existsSync(nickPath)) nicks = JSON.parse(fs.readFileSync(nickPath));
    nicks[nickname] = ip;
    fs.writeFileSync(nickPath, JSON.stringify(nicks, null, 2));
    console.log(`Registered nickname ${nickname} at ${ip}`);
}

export function getNicknameIP(nickname) {
    if (!fs.existsSync(nickPath)) return null;
    const nicks = JSON.parse(fs.readFileSync(nickPath));
    return nicks[nickname] || null;
}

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
    console.log(chalk.bold("NICKNAME".padEnd(maxLen) + "IP ADDRESS"));
    console.log("─".repeat(maxLen + 18));
    for (const [nick, ip] of entries) {
        console.log(chalk.cyan(nick.padEnd(maxLen)) + chalk.white(ip ?? "unknown"));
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
