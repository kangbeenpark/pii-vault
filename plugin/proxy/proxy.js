// 개인정보 금고 중계. Claude Code와 AI 서버 사이에서 내 컴퓨터 안에서만 돕니다.
// 나가는 요청: 모든 문장의 개인정보를 가명으로 바꿉니다. 그림, PDF는 보내지 않습니다.
// 들어오는 답: 가명을 원래 값으로 되돌려 Claude Code에 넘깁니다. 생각 과정(thinking)은 서명 때문에 그대로 둡니다.
// 가명 처리 중 오류가 나면 요청을 보내지 않습니다.
"use strict";
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");
const E = require("../server/engine.js");

const UPSTREAM = new URL(process.env.PII_VAULT_UPSTREAM || "https://api.anthropic.com");
const TOKEN_MAX = 16; // "[외국인등록번호001]" 12자 + 여유

// ---------- 나가는 요청 ----------
const DROPPED = (kind) => ({ type: "text", text: `[개인정보 금고: ${kind}은(는) 가명 처리를 할 수 없어 보내지 않았습니다]` });

function maskRequest(body, M) {
  const texts = [];
  const each = (fn) => {
    const walk = (v) => (typeof v === "string" ? fn(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
    const blocks = (c) => {
      if (typeof c === "string") return fn(c);
      if (!Array.isArray(c)) return c;
      return c.map((b) => {
        if (!b || typeof b !== "object") return b;
        if (b.type === "text") return { ...b, text: fn(b.text) };
        if (b.type === "tool_use" || b.type === "server_tool_use") return { ...b, input: walk(b.input) };
        if (b.type === "tool_result") return { ...b, content: blocks(b.content) };
        if (b.type === "image") return DROPPED("그림");
        if (b.type === "document") return DROPPED("문서 파일");
        return b; // thinking, redacted_thinking 등은 그대로
      });
    };
    const out = { ...body };
    if (out.system !== undefined) out.system = blocks(out.system);
    if (Array.isArray(out.messages)) out.messages = out.messages.map((m) => ({ ...m, content: blocks(m.content) }));
    return out;
  };
  each((s) => { texts.push(s); return s; });
  for (const t of texts) M.prescan(t, "중계"); // 이름을 먼저 모두 등록해야 앞쪽 문장에서도 바뀝니다
  return each((s) => M.maskText(s, "중계"));
}

// ---------- 들어오는 답 ----------
function restorer(store) {
  const entries = Object.entries(store.표).sort((a, b) => b[0].length - a[0].length);
  const plain = (s) => { for (const [k, v] of entries) if (s.includes(k)) s = s.split(k).join(v); return s; };
  const json = (s) => { for (const [k, v] of entries) if (s.includes(k)) s = s.split(k).join(JSON.stringify(v).slice(1, -1)); return s; };
  const deep = (v) => (typeof v === "string" ? plain(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  return { plain, json, deep };
}

// 가명이 조각으로 나뉘어 올 수 있어, 끝에 열린 '['가 있으면 그 뒤는 다음 조각과 합쳐서 바꿉니다.
function splitSafe(buf) {
  const i = buf.lastIndexOf("[");
  if (i >= 0 && buf.indexOf("]", i) < 0 && buf.length - i <= TOKEN_MAX) return [buf.slice(0, i), buf.slice(i)];
  return [buf, ""];
}

function sseTransformer(store) {
  const R = restorer(store);
  const blocks = {};
  let carry = "";
  const ev = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  const handle = (raw) => {
    const lines = raw.split("\n");
    const dataLine = lines.find((l) => l.startsWith("data:"));
    if (!dataLine) return raw + "\n\n";
    let d;
    try { d = JSON.parse(dataLine.slice(5).trim()); } catch { return raw + "\n\n"; }
    const name = (lines.find((l) => l.startsWith("event:")) || "").slice(6).trim() || d.type;
    if (d.type === "content_block_start") {
      blocks[d.index] = { type: d.content_block && d.content_block.type, buf: "" };
      if (d.content_block && d.content_block.type === "text" && d.content_block.text) d.content_block.text = R.plain(d.content_block.text);
      return ev(name, d);
    }
    if (d.type === "content_block_delta" && blocks[d.index]) {
      const b = blocks[d.index];
      const key = d.delta.type === "text_delta" ? "text" : d.delta.type === "input_json_delta" ? "partial_json" : null;
      if (!key) return raw + "\n\n"; // thinking_delta, signature_delta 는 그대로
      const [safe, rest] = splitSafe(b.buf + d.delta[key]);
      b.buf = rest;
      b.key = key;
      if (!safe) return "";
      d.delta[key] = key === "text" ? R.plain(safe) : R.json(safe);
      return ev(name, d);
    }
    if (d.type === "content_block_stop" && blocks[d.index]) {
      const b = blocks[d.index];
      let pre = "";
      if (b.buf) {
        const type = b.key === "text" ? "text_delta" : "input_json_delta";
        pre = ev("content_block_delta", { type: "content_block_delta", index: d.index, delta: { type, [b.key]: b.key === "text" ? R.plain(b.buf) : R.json(b.buf) } });
      }
      delete blocks[d.index];
      return pre + raw + "\n\n";
    }
    return raw + "\n\n";
  };
  return {
    push(chunk) {
      carry += chunk.replace(/\r\n/g, "\n");
      let out = "", i;
      while ((i = carry.indexOf("\n\n")) >= 0) { out += handle(carry.slice(0, i)); carry = carry.slice(i + 2); }
      return out;
    },
    end() { const rest = carry ? handle(carry) : ""; carry = ""; return rest; },
  };
}

function restoreMessage(msg, store) {
  const R = restorer(store);
  if (!msg || !Array.isArray(msg.content)) return msg;
  return { ...msg, content: msg.content.map((b) => (b.type === "text" ? { ...b, text: R.plain(b.text) } : b.type === "tool_use" ? { ...b, input: R.deep(b.input) } : b)) };
}

// ---------- 서버 ----------
function decode(buf, enc) {
  enc = String(enc || "").toLowerCase();
  if (!enc || enc === "identity") return buf;
  if (enc === "gzip" || enc === "x-gzip") return zlib.gunzipSync(buf);
  if (enc === "deflate") return zlib.inflateSync(buf);
  if (enc === "br") return zlib.brotliDecompressSync(buf);
  throw new Error(`압축 형식(${enc})을 풀 수 없습니다`);
}

function errorReply(res, msg) {
  res.writeHead(400, { "content-type": "application/json" });
  res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: `개인정보 금고 중계: ${msg} 요청을 보내지 않았습니다.` } }));
}

function createProxy(root, opts = {}) {
  const P = E.paths(root);
  const log = (line) => { try { fs.appendFileSync(path.join(P.금고, "중계기록.txt"), `${new Date().toISOString()} ${line}\n`, "utf8"); } catch {} };
  return http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      let body = Buffer.concat(chunks);
      const headers = { ...req.headers, host: UPSTREAM.host, "accept-encoding": "identity" };
      delete headers["content-length"];
      const isMessages = req.method === "POST" && /^\/v1\/messages(\/count_tokens)?(\?|$)/.test(req.url);
      let store = null, stream = false;
      if (isMessages) {
        try {
          const json = JSON.parse(decode(body, req.headers["content-encoding"]).toString("utf8"));
          const M = E.createMasker(root);
          const masked = maskRequest(json, M);
          M.save();
          E.appendReview(P, M.review, "중계");
          store = M.store;
          stream = !!json.stream;
          body = Buffer.from(JSON.stringify(masked), "utf8");
          delete headers["content-encoding"];
          log(`${req.url.split("?")[0]} 새 가명 ${M.added()}개, 대응표 ${Object.keys(store.표).length}개`);
          if (opts.debugDir) fs.writeFileSync(path.join(opts.debugDir, `보낸요청_${Date.now()}.json`), body);
        } catch (e) {
          log(`멈춤: ${e.message}`);
          return errorReply(res, e.message);
        }
      }
      headers["content-length"] = String(body.length);
      const up = (UPSTREAM.protocol === "http:" ? http : https).request({ protocol: UPSTREAM.protocol, hostname: UPSTREAM.hostname, port: UPSTREAM.port || undefined, path: req.url, method: req.method, headers }, (ur) => {
        const h = { ...ur.headers };
        if (!store || ur.statusCode !== 200) { res.writeHead(ur.statusCode, h); return ur.pipe(res); }
        delete h["content-length"];
        if (stream || /event-stream/.test(String(h["content-type"]))) {
          res.writeHead(ur.statusCode, h);
          const T = sseTransformer(store);
          ur.setEncoding("utf8");
          ur.on("data", (c) => { const o = T.push(c); if (o) res.write(o); });
          ur.on("end", () => { res.end(T.end()); });
          ur.on("error", () => res.end());
        } else {
          const parts = [];
          ur.on("data", (c) => parts.push(c));
          ur.on("end", () => {
            let text = Buffer.concat(parts).toString("utf8");
            try { const j = JSON.parse(text); text = JSON.stringify(j.content ? restoreMessage(j, store) : j); } catch {}
            res.writeHead(ur.statusCode, h);
            res.end(text);
          });
        }
      });
      up.on("error", (e) => { if (!res.headersSent) { res.writeHead(502, { "content-type": "application/json" }); } res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "개인정보 금고 중계: AI 서버에 연결하지 못했습니다. " + e.message } })); });
      up.end(body);
    });
  });
}

module.exports = { createProxy, maskRequest, sseTransformer, restoreMessage, splitSafe };
