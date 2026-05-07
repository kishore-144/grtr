import https from "https";
import chalk from "chalk";
import { WebSocketServer, WebSocket } from "ws";
import { getCert } from "./cert.js";

// ---------------------------------------------------------------------------
// WAN relay server
//
// Protocol (all frames are JSON unless noted as BINARY):
//
//  Receiver → Relay: { type:"register", nickname, token }
//  Relay → Receiver: { type:"registered" }
//
//  Sender → Relay:   { type:"send", target, filename, size, senderHostname, token }
//  Relay → Receiver: { type:"incoming", from, filename, size }
//  Receiver → Relay: { type:"ready" }
//  Relay → Sender:   { type:"go" }
//
//  Sender → Relay:   <BINARY frames — raw file bytes>
//  Relay → Receiver: <BINARY frames — forwarded>
//  When bytesForwarded >= size:
//    Relay → Receiver: { type:"done" }
//    Relay → Sender:   { type:"done" }
//
// Token validation applies to every "register" and "send" message when a
// token is configured on the relay.
// ---------------------------------------------------------------------------

export function startRelay(port = 9090, { token = null } = {}) {
    const { cert, key } = getCert();
    const server = https.createServer({ cert, key });
    const wss = new WebSocketServer({ server });

    // nickname → WebSocket (receiver connections)
    const receivers = new Map();
    // senderWs → { receiverWs, size, forwarded, filename }
    const sessions = new Map();

    wss.on("connection", (ws) => {
        ws.on("error", () => {}); // prevent unhandled error from crashing relay

        ws.on("message", (data, isBinary) => {
            // ── Binary frame: file chunk from sender → forward to receiver ──
            if (isBinary) {
                const session = sessions.get(ws);
                if (!session || session.receiverWs.readyState !== WebSocket.OPEN) {
                    ws.close(1008, "no active session");
                    return;
                }
                session.receiverWs.send(data, { binary: true });
                session.forwarded += data.byteLength;

                if (session.forwarded >= session.size) {
                    // Transfer complete — notify both sides
                    session.receiverWs.send(JSON.stringify({ type: "done" }));
                    ws.send(JSON.stringify({ type: "done" }));
                    sessions.delete(ws);
                    console.log(chalk.green(`  ✔ Relayed: ${session.filename}`));
                }
                return;
            }

            // ── Control frame ──
            let msg;
            try {
                msg = JSON.parse(data.toString());
            } catch {
                return; // malformed JSON — ignore silently
            }

            // Token check (skip for "ready" messages which don't carry token)
            if (token !== null && msg.type !== "ready") {
                if (msg.token !== token) {
                    ws.send(JSON.stringify({ type: "error", message: "Invalid token" }));
                    ws.close(1008, "unauthorized");
                    return;
                }
            }

            switch (msg.type) {
                case "register": {
                    receivers.set(msg.nickname, ws);
                    ws.send(JSON.stringify({ type: "registered" }));
                    console.log(chalk.gray(`  → Receiver registered: ${msg.nickname}`));

                    // Clean up on disconnect
                    ws.once("close", () => {
                        receivers.delete(msg.nickname);
                        console.log(chalk.gray(`  ← Receiver disconnected: ${msg.nickname}`));
                    });
                    break;
                }

                case "send": {
                    const receiverWs = receivers.get(msg.target);
                    if (!receiverWs || receiverWs.readyState !== WebSocket.OPEN) {
                        ws.send(
                            JSON.stringify({
                                type: "error",
                                message: `'${msg.target}' is not connected to the relay.`,
                            })
                        );
                        return;
                    }

                    sessions.set(ws, {
                        receiverWs,
                        size: msg.size,
                        forwarded: 0,
                        filename: msg.filename,
                    });

                    // Notify receiver about incoming transfer
                    receiverWs.send(
                        JSON.stringify({
                            type: "incoming",
                            from: msg.senderHostname ?? "unknown",
                            filename: msg.filename,
                            size: msg.size,
                        })
                    );

                    // Clean up session if sender disconnects mid-transfer
                    ws.once("close", () => {
                        const s = sessions.get(ws);
                        if (s) {
                            s.receiverWs.send(JSON.stringify({ type: "error", message: "Sender disconnected" }));
                            sessions.delete(ws);
                        }
                    });

                    console.log(
                        chalk.cyan(`  ↔ Transfer: '${msg.filename}' → ${msg.target}`)
                    );
                    break;
                }

                case "ready": {
                    // Receiver is ready — find the waiting sender and tell it to go
                    for (const [senderWs, session] of sessions) {
                        if (session.receiverWs === ws) {
                            senderWs.send(JSON.stringify({ type: "go" }));
                            break;
                        }
                    }
                    break;
                }

                default:
                    break;
            }
        });
    });

    server.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
            console.error(
                chalk.redBright(`✖ Port ${port} is already in use. Choose a different relay port.`)
            );
            process.exit(1);
        }
        throw err;
    });

    server.listen(port, "0.0.0.0", () => {
        console.log(chalk.cyan(`☁️  WAN relay listening on port ${port} (WSS)`));
        if (token) {
            console.log(chalk.gray("  Token authentication: enabled"));
        } else {
            console.log(chalk.yellow("  ⚠ No token set — relay is open to anyone. Run: grtr token rotate"));
        }
    });

    return { wss, server };
}
