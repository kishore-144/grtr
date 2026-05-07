// sender.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import { sendFile, discoverDevice } from "../../src/core/sender.js";
import { getNicknameIP } from "../../src/core/nickname.js";
import axios from "axios";

// ---------------------------------------------------------------------------
// Module-level mocks (hoisted before any import resolves)
// ---------------------------------------------------------------------------

vi.mock("../../src/core/nickname.js", () => ({
    getNicknameIP: vi.fn(),
}));

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

// FormData mock — provides the minimal surface used by sendFile
vi.mock("form-data", () => ({
    default: class FormDataMock {
        append() {}
        getHeaders() {
            return { "content-type": "multipart/form-data; boundary=---" };
        }
        getLengthSync() {
            return 1024;
        }
    },
}));

// ---------------------------------------------------------------------------
// sendFile()
// ---------------------------------------------------------------------------

describe("sendFile()", () => {
    let consoleLogMock;

    beforeEach(() => {
        consoleLogMock = vi
            .spyOn(console, "log")
            .mockImplementation(() => {});
        vi.spyOn(process.stdout, "write").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    // Test Case: 1
    it("logs an error and returns early when the path does not exist", async () => {
        vi.spyOn(fs, "existsSync").mockReturnValue(false);

        await sendFile("laptop", "/nonexistent/file.txt");

        expect(consoleLogMock).toHaveBeenCalledWith(
            expect.stringContaining("/nonexistent/file.txt")
        );
        expect(axios.post).not.toHaveBeenCalled();
    });

    // Test Case: 2
    // The pre-flight POST /request returns a 404-shaped error (server not in
    // confirm mode) → sendFile treats it as "no confirm required" and proceeds.
    it("uploads file directly when nickname IP is already known", async () => {
        vi.spyOn(fs, "existsSync").mockReturnValue(true);
        vi.spyOn(fs, "statSync").mockReturnValue({ isDirectory: () => false });
        vi.spyOn(fs, "createReadStream").mockReturnValue({});
        getNicknameIP.mockReturnValue("192.168.1.100");

        // /request → 404 (no confirm mode, sender proceeds)
        axios.post.mockRejectedValueOnce(
            Object.assign(new Error("Not Found"), { response: { status: 404 } })
        );
        // /upload → success
        axios.post.mockResolvedValueOnce({ status: 200 });

        await sendFile("laptop", "/fake/file.txt");

        expect(axios.post).toHaveBeenCalledWith(
            "http://192.168.1.100:5050/upload",
            expect.anything(),
            expect.anything()
        );
        expect(consoleLogMock).toHaveBeenCalledWith(
            expect.stringContaining("completed")
        );
    });

    // Test Case: 3
    // Pre-flight reaches the server but the upload itself fails with a network error.
    it("logs transfer failure when the upload request fails", async () => {
        vi.spyOn(fs, "existsSync").mockReturnValue(true);
        vi.spyOn(fs, "statSync").mockReturnValue({ isDirectory: () => false });
        vi.spyOn(fs, "createReadStream").mockReturnValue({});
        getNicknameIP.mockReturnValue("192.168.1.100");

        // /request → 404 (no confirm mode)
        axios.post.mockRejectedValueOnce(
            Object.assign(new Error("Not Found"), { response: { status: 404 } })
        );
        // /upload → network failure
        axios.post.mockRejectedValueOnce(new Error("Connection refused"));

        await sendFile("laptop", "/fake/file.txt");

        expect(consoleLogMock).toHaveBeenCalledWith(
            expect.stringContaining("Transfer failed")
        );
    });

    // Test Case: 4
    it("logs an error when no IP is found and discovery returns null", async () => {
        vi.spyOn(fs, "existsSync").mockReturnValue(true);
        getNicknameIP.mockReturnValue(null);
        // Empty interfaces → discoverDevice returns null immediately
        vi.spyOn(os, "networkInterfaces").mockReturnValue({});

        await sendFile("unknowndevice", "/fake/file.txt");

        expect(consoleLogMock).toHaveBeenCalledWith(
            expect.stringContaining("unknowndevice")
        );
        expect(axios.post).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// discoverDevice()
// ---------------------------------------------------------------------------

describe("discoverDevice()", () => {
    let consoleLogMock;

    beforeEach(() => {
        consoleLogMock = vi
            .spyOn(console, "log")
            .mockImplementation(() => {});
        vi.spyOn(process.stdout, "write").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    // Test Case: 1
    it("returns null and logs an error when no valid interfaces are found", async () => {
        vi.spyOn(os, "networkInterfaces").mockReturnValue({});

        const ip = await discoverDevice("laptop");

        expect(ip).toBeNull();
        expect(consoleLogMock).toHaveBeenCalledWith(
            expect.stringContaining("No valid network interface")
        );
    });

    // Test Case: 2
    it("returns null when no host on the subnet responds with a matching nickname", async () => {
        vi.spyOn(os, "networkInterfaces").mockReturnValue({
            eth0: [
                { family: "IPv4", internal: false, address: "10.0.0.1" },
            ],
        });
        // All /whoami requests time out / refuse
        axios.get.mockRejectedValue(new Error("ECONNREFUSED"));

        const ip = await discoverDevice("laptop");

        expect(ip).toBeNull();
    });

    // Test Case: 3
    it("returns the IP when exactly one host responds with the matching nickname", async () => {
        vi.spyOn(os, "networkInterfaces").mockReturnValue({
            eth0: [
                { family: "IPv4", internal: false, address: "10.0.0.1" },
            ],
        });
        // Only 10.0.0.42 responds with a match; all others time out
        axios.get.mockImplementation(async (url) => {
            if (url === "http://10.0.0.42:5050/whoami") {
                return { data: { nickname: "laptop" } };
            }
            throw new Error("ECONNREFUSED");
        });

        const ip = await discoverDevice("laptop");

        expect(ip).toBe("10.0.0.42");
    });

    // Test Case: 4
    it("skips virtual/loopback adapters and only scans physical interfaces", async () => {
        vi.spyOn(os, "networkInterfaces").mockReturnValue({
            // Should be excluded by the virtualPattern filter
            "vEthernet (WSL)": [
                { family: "IPv4", internal: false, address: "172.31.0.1" },
            ],
            // Real physical interface
            eth0: [
                { family: "IPv4", internal: false, address: "192.168.1.5" },
            ],
        });
        axios.get.mockRejectedValue(new Error("ECONNREFUSED"));

        await discoverDevice("laptop");

        // All scanned URLs must belong to the 192.168.1.x subnet, not 172.31.x
        const calledUrls = axios.get.mock.calls.map(([url]) => url);
        expect(
            calledUrls.every((url) => url.startsWith("http://192.168.1."))
        ).toBe(true);
        expect(
            calledUrls.some((url) => url.startsWith("http://172.31."))
        ).toBe(false);
    });
});
