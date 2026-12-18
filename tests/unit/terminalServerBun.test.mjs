import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TerminalServer } = require("../../src/main/terminalServer.ts");
const { findFreePort } = require("../../src/lib/portProbe.ts");

async function makeServer() {
    const port = await findFreePort(31000 + Math.floor(Math.random() * 2000));
    const pushes = [];
    const server = new TerminalServer({
        shell: "bash",
        params: ["--norc", "-i"],
        cwd: "/tmp",
        env: { ...process.env, TERM: "xterm-256color", PS1: "PROMPT> " },
        port,
        onPush: (channel, ...args) => pushes.push([channel, ...args]),
    });
    await server.whenListening;
    return { server, pushes };
}

function connect(server, token = server.token) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, ["edex-terminal", token]);
        const chunks = [];
        ws.addEventListener("message", (e) => chunks.push(String(e.data)));
        ws.addEventListener("open", () => resolve({ ws, text: () => chunks.join("") }));
        ws.addEventListener("error", () => reject(new Error("ws error")));
    });
}

async function waitFor(fn, timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (fn()) return;
        await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("waitFor timed out");
}

test("echo roundtrip over Bun.Terminal + ws", async () => {
    const { server } = await makeServer();
    try {
        const { ws, text } = await connect(server);
        // Shell spawns on first Resize (prompt prints once, at size).
        server.handleRendererMessage(["Resize", "100", "030"]);
        assert.ok(server.pid > 0);
        ws.send("echo hello-bun-pty\n");
        await waitFor(() => text().includes("hello-bun-pty"));
        ws.close();
    } finally {
        server.close();
    }
});

test("wrong token is rejected", async () => {
    const { server } = await makeServer();
    try {
        await assert.rejects(connect(server, "0".repeat(64)));
    } finally {
        server.close();
    }
});

test("resize reaches the shell", async () => {
    const { server } = await makeServer();
    try {
        const { ws, text } = await connect(server);
        server.handleRendererMessage(["Renderer startup"]);
        server.handleRendererMessage(["Resize", "100", "030"]);
        ws.send("stty size\n");
        await waitFor(() => text().includes("30 100"));
        ws.close();
    } finally {
        server.close();
    }
});

test("kill fires onclosed and close is idempotent", async () => {
    const { server } = await makeServer();
    const closed = new Promise((resolve) => {
        server.onclosed = (code, signal) => resolve([code, signal]);
    });
    const { ws } = await connect(server);
    server.kill();
    const [code, signal] = await closed;
    assert.equal(typeof code, "number");
    assert.equal(signal, 1); // SIGHUP
    ws.close();
    server.close();
    server.close();
});

test("bind conflict rejects whenListening with EADDRINUSE", async () => {
    const { server } = await makeServer();
    const dup = new TerminalServer({
        shell: "bash",
        params: ["--norc", "-i"],
        cwd: "/tmp",
        env: { ...process.env },
        port: server.port,
        onPush: () => {},
    });
    try {
        await assert.rejects(dup.whenListening, (err) => err.code === "EADDRINUSE");
    } finally {
        dup.close();
        server.close();
    }
});
