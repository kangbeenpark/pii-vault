#!/usr/bin/env node
// 개인정보 금고 MCP 서버. 외부 패키지 없이 표준입출력(JSON-RPC)으로 동작합니다.
// 모든 도구는 원래 값을 돌려주지 않습니다. 가명자료 내용과 개수만 돌려줍니다.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const E = require("./engine.js");

const VERSION = "0.3.0";
let ROOT = process.env.PII_VAULT_DIR || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const P = () => E.paths(ROOT);

const safeName = (n) => {
  const b = path.basename(String(n || ""));
  if (!b || b.startsWith(".")) throw new Error("파일 이름이 올바르지 않습니다");
  return b;
};

function gws(args) {
  const exe = process.platform === "win32" ? "gws.cmd" : "gws";
  try {
    const out = execFileSync(exe, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
    const i = [out.indexOf("{"), out.indexOf("[")].filter((x) => x >= 0);
    return out.trim() ? JSON.parse(out.slice(i.length ? Math.min(...i) : 0)) : {};
  } catch (e) {
    if (e.code === "ENOENT") throw new Error("구글 연결 도구(gws)가 설치되어 있지 않습니다.");
    const msg = String(e.stderr || e.message).trim().split("\n").pop().slice(0, 200);
    throw new Error("구글 연결 오류: " + msg);
  }
}

const summary = (r) => `가명 처리를 마쳤습니다.\n- 파일 ${r.files}개, 행과 줄 ${r.rows}개\n- 가명으로 바꾼 값 ${r.values}개 (대응표는 개인정보_금고 폴더)\n- 담당자가 확인할 항목 ${r.review}개: 개인정보_금고/검수표.txt 를 담당자가 직접 열어 확인해 주세요.`;

const TOOLS = {
  vault_start: {
    description: "개인정보 금고 폴더를 만듭니다. 처음 한 번 실행합니다. 이미 있으면 그대로 둡니다.",
    schema: { type: "object", properties: { folder: { type: "string", description: "금고를 만들 폴더. 비우면 현재 작업 폴더" } } },
    run: ({ folder }) => {
      if (folder) ROOT = path.resolve(folder);
      E.init(ROOT);
      return `금고를 준비했습니다: ${ROOT}\n실제 자료는 담당자가 개인정보_원본 폴더에 직접 넣습니다(vault_open_folder 로 폴더를 열 수 있습니다). 넣은 뒤 vault_mask 를 실행합니다.\n읽는 형식: xlsx, csv, docx, hwpx, txt, md. hwp, pdf, xls 는 형식을 바꿔 넣습니다.`;
    },
  },
  vault_mask: {
    description: "개인정보_원본 폴더의 자료(xlsx, csv, docx, hwpx, txt, md)를 가명으로 바꿔 가명자료 폴더에 저장합니다. 개수만 돌려줍니다.",
    schema: { type: "object", properties: {} },
    run: () => summary(E.mask(ROOT)),
  },
  vault_list: {
    description: "가명자료와 AI결과 폴더의 파일 목록을 보여 줍니다.",
    schema: { type: "object", properties: {} },
    run: () => {
      const p = P();
      const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith(".")) : []);
      return `가명자료: ${ls(p.가명).join(", ") || "(없음)"}\nAI결과: ${ls(p.결과).join(", ") || "(없음)"}`;
    },
  },
  vault_read: {
    description: "가명자료 폴더의 파일 하나를 읽습니다. 이름, 연락처 등은 [인물001] 같은 가명으로 되어 있습니다. 가명은 고치거나 추측하지 말고 그대로 씁니다.",
    schema: { type: "object", properties: { file: { type: "string" } }, required: ["file"] },
    run: ({ file }) => {
      const f = path.join(P().가명, safeName(file));
      if (!fs.existsSync(f)) throw new Error("가명자료에 없는 파일입니다. vault_list 로 이름을 확인하세요.");
      const t = fs.readFileSync(f, "utf8").replace(/^﻿/, "");
      return t.length > 200000 ? t.slice(0, 200000) + "\n…(뒤는 잘렸습니다)" : t;
    },
  },
  vault_save_result: {
    description: "AI가 만든 결과(가명 그대로)를 AI결과 폴더에 저장합니다. csv, md, txt, html. 메일 초안 파일 형식: '받는 사람: [이메일001]' 줄, '제목: …' 줄, '-----' 줄 뒤 본문. 여러 통은 '=====' 줄로 나눕니다.",
    schema: { type: "object", properties: { file: { type: "string" }, content: { type: "string" } }, required: ["file", "content"] },
    run: ({ file, content }) => {
      const name = safeName(file);
      if (![".csv", ".md", ".txt", ".html"].includes(path.extname(name).toLowerCase())) throw new Error("csv, md, txt, html 파일만 저장합니다");
      fs.mkdirSync(P().결과, { recursive: true });
      fs.writeFileSync(path.join(P().결과, name), content, "utf8");
      return `AI결과/${name} 에 저장했습니다.`;
    },
  },
  vault_restore: {
    description: "AI결과 폴더의 가명을 원래 값으로 되돌려 복원결과 폴더에 저장합니다. md, txt 는 워드(docx) 파일도 함께 만듭니다. 되돌린 내용은 돌려주지 않습니다. 담당자가 복원결과 폴더를 직접 엽니다.",
    schema: { type: "object", properties: {} },
    run: () => `파일 ${E.restore(ROOT)}개를 되돌려 복원결과 폴더에 저장했습니다. 담당자가 직접 열어 확인해 주세요.`,
  },
  vault_import_sheet: {
    description: "구글 시트 탭을 가져와 개인정보_원본에 저장하고 바로 가명 처리합니다. 시트 내용은 돌려주지 않습니다. gws 연결이 필요합니다.",
    schema: { type: "object", properties: { spreadsheet_id: { type: "string" }, tab: { type: "string" } }, required: ["spreadsheet_id", "tab"] },
    run: ({ spreadsheet_id, tab }) => {
      E.init(ROOT);
      const rows = gws(["sheets", "+read", "--spreadsheet", spreadsheet_id, "--range", tab, "--format", "json"]).values || [];
      fs.writeFileSync(path.join(P().원본, `시트_${tab.replace(/[^0-9A-Za-z가-힣]/g, "")}.csv`), E.toCsv(rows), "utf8");
      return `시트 '${tab}' 에서 ${Math.max(rows.length - 1, 0)}행을 가져왔습니다.\n` + summary(E.mask(ROOT));
    },
  },
  vault_import_gmail: {
    description: "Gmail에서 검색어에 맞는 메일을 가져와 개인정보_원본에 저장하고 바로 가명 처리합니다. 메일 내용은 돌려주지 않습니다. gws 연결이 필요합니다.",
    schema: { type: "object", properties: { query: { type: "string", description: "Gmail 검색어. 예: is:unread" }, max: { type: "number" } }, required: ["query"] },
    run: ({ query, max = 10 }) => {
      const p = E.init(ROOT);
      const list = gws(["gmail", "users", "messages", "list", "--params", JSON.stringify({ userId: "me", q: query, maxResults: Math.min(Number(max) || 10, 50) })]);
      const bodyOf = (part) => {
        if (part.mimeType === "text/plain" && part.body && part.body.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
        for (const c of part.parts || []) { const t = bodyOf(c); if (t) return t; }
        return "";
      };
      const blocks = [], senders = [];
      for (const m of list.messages || []) {
        const msg = gws(["gmail", "users", "messages", "get", "--params", JSON.stringify({ userId: "me", id: m.id, format: "full" })]);
        const h = Object.fromEntries((msg.payload.headers || []).map((x) => [x.name, x.value]));
        const from = h.From || "";
        const name = from.replace(/\s*<.*?>/, "").replace(/"/g, "").trim();
        if (/^[가-힣]{2,4}$/.test(name)) senders.push(name);
        blocks.push(`메일번호: ${m.id}\n보낸 사람: ${from}\n날짜: ${h.Date || ""}\n제목: ${h.Subject || ""}\n\n${bodyOf(msg.payload).trim()}\n`);
      }
      const d = new Date();
      fs.writeFileSync(path.join(p.원본, `메일_${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.txt`), blocks.join("\n==========\n"), "utf8");
      if (senders.length) {
        const old = fs.existsSync(p.명단) ? fs.readFileSync(p.명단, "utf8").split(/\r?\n/) : [];
        fs.writeFileSync(p.명단, [...new Set([...old, ...senders])].join("\n") + "\n", "utf8");
      }
      return `메일 ${blocks.length}통을 가져왔습니다.\n` + summary(E.mask(ROOT));
    },
  },
  vault_upload_sheet: {
    description: "AI결과의 csv 파일을 원래 값으로 되돌려 구글 시트에 씁니다. 실행 전에 무엇을 어디에 올리는지 사용자에게 보여 주고 확인을 받습니다.",
    schema: { type: "object", properties: { file: { type: "string" }, spreadsheet_id: { type: "string" }, range: { type: "string", description: "예: 집계!A1" } }, required: ["file", "spreadsheet_id", "range"] },
    run: ({ file, spreadsheet_id, range }) => {
      const f = path.join(P().결과, safeName(file));
      if (!fs.existsSync(f)) throw new Error("AI결과에 없는 파일입니다");
      const rows = E.parseCsv(E.restoreText(fs.readFileSync(f, "utf8"), E.loadStore(P())));
      gws(["sheets", "spreadsheets", "values", "update", "--params", JSON.stringify({ spreadsheetId: spreadsheet_id, range, valueInputOption: "USER_ENTERED" }), "--json", JSON.stringify({ values: rows })]);
      return `${rows.length}행을 원래 값으로 되돌려 시트에 올렸습니다.`;
    },
  },
  vault_create_drafts: {
    description: "AI결과의 메일 초안 파일을 원래 값으로 되돌려 Gmail 임시보관함 초안으로 만듭니다. 보내지는 않습니다. 실행 전에 몇 통을 누구에게 만드는지 사용자에게 확인을 받습니다.",
    schema: { type: "object", properties: { file: { type: "string" } }, required: ["file"] },
    run: ({ file }) => {
      const f = path.join(P().결과, safeName(file));
      if (!fs.existsSync(f)) throw new Error("AI결과에 없는 파일입니다");
      const text = E.restoreText(fs.readFileSync(f, "utf8"), E.loadStore(P()));
      const drafts = [];
      for (const chunk of text.split(/\r?\n=====\r?\n/)) {
        const i = chunk.indexOf("-----");
        if (i < 0) continue;
        const meta = Object.fromEntries(chunk.slice(0, i).split(/\r?\n/).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
        const to = meta["받는 사람"] || "";
        if (to.includes("[") || !to.includes("@")) throw new Error(`${drafts.length + 1}번째 초안의 받는 사람을 되돌리지 못했습니다. 대응표에 없는 가명입니다. 초안은 한 통도 만들지 않았습니다.`);
        drafts.push([to, meta["제목"] || "", chunk.slice(i + 5).trim()]);
      }
      if (!drafts.length) throw new Error("초안 형식을 찾지 못했습니다. '받는 사람:', '제목:', '-----' 줄이 있어야 합니다.");
      let n = 0;
      for (const [to, subject, body] of drafts) {
        gws(["gmail", "+send", "--to", to, "--subject", subject, "--body", body, "--draft"]);
        n++;
      }
      return `메일 초안 ${n}통을 임시보관함에 만들었습니다. 보내기는 Gmail에서 직접 합니다.`;
    },
  },
  vault_read_file: {
    description: "아무 폴더의 자료 파일(xlsx, csv, docx, hwpx, txt, md, json, html)을 가명본으로 바꿔 읽습니다. 엑셀, 워드, 한글 파일은 Read 대신 이 도구로 엽니다. 원래 값은 돌려주지 않습니다.",
    schema: { type: "object", properties: { path: { type: "string", description: "파일 경로. 상대 경로는 금고 폴더 기준" } }, required: ["path"] },
    run: ({ path: fp }) => {
      const src = path.resolve(ROOT, String(fp || ""));
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error("파일을 찾지 못했습니다: " + fp);
      const r = E.maskFile(ROOT, src);
      const t = fs.readFileSync(r.out, "utf8").replace(/^\ufeff/, "");
      const head = `가명본: 가명자료/${E.AUTO_DIR}/${path.basename(r.out)}${r.review ? ` (담당자가 검수표에서 확인할 항목 ${r.review}개)` : ""}\n\n`;
      return head + (t.length > 200000 ? t.slice(0, 200000) + "\n…(뒤는 잘렸습니다)" : t);
    },
  },
  vault_status: {
    description: "금고 상태를 점검합니다. 폴더별 파일 수와 안전 점검 항목을 보여 줍니다. 원래 값은 보여 주지 않습니다.",
    schema: { type: "object", properties: {} },
    run: () => {
      const s = E.status(ROOT);
      if (!s.ready) return `이 폴더(${ROOT})에는 아직 금고가 없습니다. vault_start 로 만듭니다.`;
      return [
        `금고 위치: ${ROOT}`,
        `- 개인정보_원본 ${s.원본}개, 가명자료 ${s.가명}개, AI결과 ${s.결과}개, 복원결과 ${s.복원}개`,
        `- 대응표에 든 값 ${s.대응값}개`,
        `- 깃 제외 설정: ${s.ignored ? "되어 있음" : "없음 (vault_start 를 다시 실행하세요)"}`,
        "",
        "담당자 확인 사항",
        "- 개인 요금제(Pro, Max)라면 claude.ai 설정 > 개인정보 보호에서 'Claude 개선에 도움' 항목을 껐는지 확인합니다. 팀, 엔터프라이즈 요금제는 기본으로 학습에 쓰지 않습니다.",
        "- 대화창에는 실제 이름, 연락처를 적지 않습니다.",
        "- 작업이 끝나면 vault_finish 로 원본, 대응표, 가명자료를 지웁니다.",
      ].join("\n");
    },
  },
  vault_open_folder: {
    description: "담당자가 파일을 넣거나 확인할 수 있게 금고 폴더를 파인더(윈도우는 탐색기)로 엽니다. 내용은 읽지 않습니다. which: 원본, 복원, 검수표, 금고",
    schema: { type: "object", properties: { which: { type: "string", enum: ["원본", "복원", "검수표", "금고"] } }, required: ["which"] },
    run: ({ which }) => {
      const p = E.init(ROOT);
      const target = { 원본: p.원본, 복원: p.복원, 검수표: p.검수표, 금고: ROOT }[which];
      if (!target) throw new Error("원본, 복원, 검수표, 금고 중에서 고릅니다");
      if (which === "검수표" && !fs.existsSync(target)) throw new Error("검수표가 아직 없습니다. 가명 처리를 먼저 합니다.");
      const cmd = process.platform === "win32" ? ["explorer", [target]] : process.platform === "darwin" ? ["open", [target]] : ["xdg-open", [target]];
      try { require("child_process").spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore" }).unref(); }
      catch (e) { throw new Error("폴더를 열지 못했습니다. 직접 여세요: " + target); }
      return `${which === "검수표" ? "검수표" : which + " 폴더"}를 열었습니다: ${target}`;
    },
  },
  vault_finish: {
    description: "작업을 마치고 개인정보_원본, 대응표, 검수표, 가명자료, AI결과를 지웁니다. 지운 뒤에는 되돌릴 수 없습니다. 반드시 사용자에게 '지울까요?'를 묻고 confirm 에 '지웁니다'를 넣어 실행합니다. 복원결과는 keep_restored 가 true면 남깁니다.",
    schema: { type: "object", properties: { confirm: { type: "string", description: "사용자 확인 뒤 '지웁니다'" }, keep_restored: { type: "boolean", description: "복원결과를 남길지. 기본 true" } }, required: ["confirm"] },
    run: ({ confirm, keep_restored = true }) => {
      if (confirm !== "지웁니다") throw new Error("사용자 확인을 받은 뒤 confirm 에 '지웁니다'를 넣어 실행합니다.");
      const n = E.finish(ROOT, keep_restored !== false);
      return `파일 ${n}개를 지웠습니다. ${keep_restored !== false ? "복원결과는 남겼습니다. 기관 보관 위치로 옮긴 뒤 복원결과도 지워 주세요." : "복원결과도 지웠습니다."}`;
    },
  },
};

// ---------- JSON-RPC ----------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
function handle(req) {
  const { id, method, params } = req;
  if (method === "initialize") {
    return send({ jsonrpc: "2.0", id, result: { protocolVersion: (params && params.protocolVersion) || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "pii-vault", version: VERSION },
      instructions: "개인정보 금고. 실제 자료는 가명자료로만 다룹니다. [인물001] 같은 가명은 고치거나 추측하지 않고 그대로 씁니다. 결과는 vault_save_result 로 저장하고 vault_restore 나 업로드 도구로 되돌립니다. 올리기 전에는 사용자에게 확인을 받습니다." } });
  }
  if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") {
    return send({ jsonrpc: "2.0", id, result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.schema })) } });
  }
  if (method === "tools/call") {
    const t = TOOLS[params && params.name];
    if (!t) return send({ jsonrpc: "2.0", id, error: { code: -32602, message: "없는 도구입니다" } });
    try {
      return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: t.run(params.arguments || {}) }] } });
    } catch (e) {
      return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(e.message) }], isError: true } });
    }
  }
  if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32601, message: "지원하지 않는 요청입니다" } });
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try { handle(JSON.parse(line)); } catch (e) { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "잘못된 요청" } }); }
  }
});
