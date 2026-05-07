// index.js — programmatic API and direct-invocation help

import { startServer } from "./core/server.js";
import { sendFile, sendToMany, sendClipboard } from "./core/sender.js";
import { receiveFile } from "./core/receiver.js";
import { setMode, getMode, setAPI, getConfig, getToken, setToken, generateToken, getPort, setPort } from "./core/config.js";
import { registerNickname, getNicknameIP, getNicknameEntry, listNicknames, forgetNickname } from "./core/nickname.js";
import { getCert } from "./core/cert.js";
import { startRelay } from "./core/relay.js";

export {
    startServer,
    sendFile,
    sendToMany,
    sendClipboard,
    receiveFile,
    setMode,
    getMode,
    setAPI,
    getConfig,
    getToken,
    setToken,
    generateToken,
    getPort,
    setPort,
    registerNickname,
    getNicknameIP,
    getNicknameEntry,
    listNicknames,
    forgetNickname,
    getCert,
    startRelay,
};

if (process.argv[1].endsWith("index.js")) {
    console.log(`
grtr - Quick file/folder transfer tool
--------------------------------------
Commands:
  grtr serve <nickname> [dir]       Start a local HTTPS server for receiving files
  grtr send <nickname> <path>       Send file/folder to a nickname
  grtr send n1,n2 <path>            Send to multiple devices in parallel
  grtr clip <nickname>              Send clipboard text to a nickname
  grtr list                         List all saved nicknames
  grtr forget <nickname>            Remove a saved nickname
  grtr receive <nickname>           Prepare to receive a file
  grtr mode <lan|wan>               Switch between LAN or WAN mode
  grtr newapi <url>                 Set relay API base URL
  grtr relay [--port <n>]           Start a WAN relay server
  grtr token                        Show current auth token
  grtr token rotate                 Generate and save a new token
  grtr token set <value>            Set a specific token
  grtr token clear                  Remove token (open access)
  grtr port <number>                Set default server port
  grtr install <nickname> [dir]     Generate OS service file for auto-start

Example:
  grtr serve laptop
  grtr send laptop ./Documents/report.pdf
  grtr send laptop,desktop ./build.zip
  grtr token rotate
  `);
}
