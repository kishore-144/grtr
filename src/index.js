// index.js
// Core internal exports for grtr CLI and programmatic usage

import { startServer } from "./core/server.js";
import { sendFile, sendToMany, sendClipboard } from "./core/sender.js";
import { receiveFile } from "./core/receiver.js";
import { setMode, getMode, setAPI, getConfig } from "./core/config.js";
import {
    registerNickname,
    getNicknameIP,
    listNicknames,
    forgetNickname,
} from "./core/nickname.js";

// Export key functions for external use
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
    registerNickname,
    getNicknameIP,
    listNicknames,
    forgetNickname,
};

// Entry point when called directly
if (process.argv[1].endsWith("index.js")) {
    console.log(`
grtr - Quick file/folder transfer tool
--------------------------------------
Commands:
  grtr serve <nickname> [dir]     Start a local server for receiving files
  grtr send <nickname> <path>     Send file/folder to a nickname
  grtr clip <nickname>            Send clipboard text to a nickname
  grtr list                       List all saved nicknames
  grtr forget <nickname>          Remove a saved nickname
  grtr receive <nickname>         Prepare to receive a file
  grtr mode <lan|wan>             Switch between LAN or WAN mode
  grtr newapi <url>               Set or update relay API base URL

Example:
  grtr serve laptop
  grtr send laptop ./Documents/report.pdf
  grtr send laptop,desktop ./report.pdf
  `);
}
