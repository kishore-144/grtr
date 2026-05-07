import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { registerNickname, getNicknameIP } from "../../src/core/nickname";

const nickPath = path.join(
    process.env.HOME || process.env.USERPROFILE,
    ".grtr-nicknames.json"
);

describe("nickname.js", () => {
    let existsSyncMock;
    let readFileSyncMock;
    let writeFileSyncMock;
    let networkInterfacesMock;
    let consoleLogMock;

    beforeEach(() => {
        existsSyncMock = vi
            .spyOn(fs, "existsSync")
            .mockImplementation(() => false);
        readFileSyncMock = vi
            .spyOn(fs, "readFileSync")
            .mockImplementation(() => "{}");
        writeFileSyncMock = vi
            .spyOn(fs, "writeFileSync")
            .mockImplementation(() => {});
        networkInterfacesMock = vi
            .spyOn(os, "networkInterfaces")
            .mockReturnValue({
                eth0: [
                    {
                        family: "IPv4",
                        internal: false,
                        address: "192.168.106.69",
                    },
                ],
            });
        consoleLogMock = vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // Tests for registerNickname
    // Test Case: 1 — new entry is stored as { ip, port }
    it("registerNickname should write nickname with the appropriate IP", () => {
        registerNickname("buffer");

        expect(existsSyncMock).toHaveBeenCalledWith(nickPath);
        expect(writeFileSyncMock).toHaveBeenCalledWith(
            nickPath,
            JSON.stringify(
                { buffer: { ip: "192.168.106.69", port: 5050 } },
                null,
                2
            )
        );
        expect(consoleLogMock).toHaveBeenCalledWith(
            "Registered nickname buffer at 192.168.106.69"
        );
    });

    // Test Case: 2 — new entry coexists with a legacy string entry
    it("registerNickname should add another entry even for the same IP", () => {
        existsSyncMock.mockReturnValue(true);
        // "buffer" uses the old plain-string storage format (legacy)
        readFileSyncMock.mockReturnValue(
            JSON.stringify({ buffer: "192.168.106.69" })
        );

        registerNickname("prod");
        expect(consoleLogMock).toHaveBeenCalledWith(
            "Registered nickname prod at 192.168.106.69"
        );

        const written = JSON.parse(writeFileSyncMock.mock.calls[0][1]);
        // Legacy "buffer" entry preserved as-is; new "prod" entry uses object format
        expect(written).toEqual({
            buffer: "192.168.106.69",
            prod: { ip: "192.168.106.69", port: 5050 },
        });
    });

    // Test Case: 3 — overwriting an existing nickname updates to object format
    it("registerNickname should rewrite the IP if the same nickname is given", () => {
        existsSyncMock.mockReturnValue(true);
        readFileSyncMock.mockReturnValue(
            JSON.stringify({ buffer: "192.168.106.69" })
        );

        registerNickname("buffer");
        expect(consoleLogMock).toHaveBeenCalledWith(
            "Registered nickname buffer at 192.168.106.69"
        );

        const written = JSON.parse(writeFileSyncMock.mock.calls[0][1]);
        expect(written).toEqual({
            buffer: { ip: "192.168.106.69", port: 5050 },
        });
    });

    // Tests for getNicknameIP — backward compat: still returns plain IP string
    // Test Case: 1
    it("getNicknameIP returns null because the file does not exist", () => {
        existsSyncMock.mockReturnValue(false);
        const ip = getNicknameIP("buffer");
        expect(ip).toBeNull();
    });

    // Test Case: 2 — legacy string format still works
    it("getNicknameIP returns IP for existing nickname (legacy format)", () => {
        existsSyncMock.mockReturnValue(true);
        readFileSyncMock.mockReturnValue(
            JSON.stringify({ prod: "192.168.69.106" })
        );
        const ip = getNicknameIP("prod");
        expect(ip).toBe("192.168.69.106");
    });

    // Test Case: 3
    it("getNicknameIP returns null for nicknames that do not exist", () => {
        existsSyncMock.mockReturnValue(true);
        readFileSyncMock.mockReturnValue(
            JSON.stringify({ prod: "192.168.69.106" })
        );
        const ip = getNicknameIP("buffer");
        expect(ip).toBe(null);
    });
});
