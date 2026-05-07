import fs from "fs";
import path from "path";
import os from "os";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const selfsigned = require("selfsigned");

const grtrDir = path.join(os.homedir(), ".grtr");
const certFile = path.join(grtrDir, "cert.pem");
const keyFile = path.join(grtrDir, "key.pem");

let _cache = null;

export function getCert() {
    if (_cache) return _cache;

    if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
        _cache = {
            cert: fs.readFileSync(certFile, "utf-8"),
            key: fs.readFileSync(keyFile, "utf-8"),
        };
        return _cache;
    }

    // Generate a new self-signed cert and persist it
    fs.mkdirSync(grtrDir, { recursive: true });

    const attrs = [{ name: "commonName", value: "grtr.local" }];
    const pems = selfsigned.generate(attrs, {
        days: 3650,
        algorithm: "sha256",
        keySize: 2048,
    });

    // 0o600 = owner read/write only — private key must not be world-readable.
    // On Windows this mode is accepted by Node but ACLs govern actual access.
    fs.writeFileSync(keyFile, pems.private, { mode: 0o600 });
    fs.writeFileSync(certFile, pems.cert, { mode: 0o644 });

    _cache = { cert: pems.cert, key: pems.private };
    return _cache;
}

export function getCertDir() {
    return grtrDir;
}
