import fs from "fs";
import path from "path";
import crypto from "crypto";

const configPath = path.join(
    process.env.HOME || process.env.USERPROFILE,
    ".grtr.json"
);

export function getConfig() {
    if (!fs.existsSync(configPath))
        return { mode: "lan", api: "https://grtr-relay.example.com" };
    return JSON.parse(fs.readFileSync(configPath, "utf-8"));
}

export function setMode(mode) {
    const cfg = getConfig();
    cfg.mode = mode;
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
}

export function getMode() {
    return getConfig().mode;
}

export function setAPI(url) {
    const cfg = getConfig();
    cfg.api = url;
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
}

// ---------------------------------------------------------------------------
// Token — shared secret for authenticating senders to receivers
// ---------------------------------------------------------------------------

export function getToken() {
    return getConfig().token ?? null;
}

export function setToken(t) {
    const cfg = getConfig();
    cfg.token = t;
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
}

export function generateToken() {
    return crypto.randomBytes(32).toString("hex");
}

// ---------------------------------------------------------------------------
// Port — default port for grtr server
// ---------------------------------------------------------------------------

export function getPort() {
    return getConfig().port ?? 5050;
}

export function setPort(n) {
    const cfg = getConfig();
    cfg.port = n;
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
}
