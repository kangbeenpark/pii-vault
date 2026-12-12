#!/usr/bin/env node
// 금고 폴더에서 중계 프로그램을 켜고 Claude Code를 엽니다. Claude Code를 닫으면 중계도 꺼집니다.
// 사용: node start.js <금고 폴더> [Claude Code에 넘길 인자...]
"use strict";
const path = require("path");
const { spawn } = require("child_process");
const E = require("../server/engine.js");
const { createProxy } = require("./proxy.js");

const root = path.resolve(process.argv[2] || process.cwd());
E.init(root);
const server = createProxy(root, { debugDir: process.env.PII_VAULT_DEBUG_DIR });
process.on("SIGINT", () => {}); // Ctrl+C 는 Claude Code가 받습니다
server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  const env = { ...process.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, PII_VAULT_PROXY: "1", PII_VAULT_DIR: root };
  // 윈도우는 claude.exe, claude.cmd 어느 쪽이든 셸이 찾게 합니다
  const child = spawn("claude", process.argv.slice(3), { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" });
  child.on("error", (e) => { console.error("Claude Code를 열지 못했습니다: " + e.message); server.close(); process.exit(1); });
  child.on("exit", (code) => { server.close(); process.exit(code || 0); });
});
