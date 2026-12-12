#!/usr/bin/env node
// 개인정보 금고 자동 시험. 가상 자료만 씁니다.  실행: node test/run.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, spawn } = require("child_process");
const E = require("../plugin/server/engine.js");

const HERE = __dirname;
const KIT = path.join(HERE, "..", "samples");
const GUARD = path.join(HERE, "..", "plugin", "hooks", "guard.js");
const SERVER = path.join(HERE, "..", "plugin", "server", "server.js");
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log("  실패: " + name); } };

const root = fs.mkdtempSync(path.join(os.tmpdir(), "금고시험-"));
const p = E.init(root);

// ---- 1. 가명 처리: xlsx, txt, docx, hwpx, 지원하지 않는 형식 ----
for (const f of ["상담기록.xlsx", "사례메모.txt"]) fs.copyFileSync(path.join(KIT, f), path.join(p.원본, f));
E.writeDocx(path.join(p.원본, "사례회의록.docx"), "사례회의록\n박지우 학생 보호자 연락처 010-1234-5678\n주민번호 080101-4123456\n서울 마포구 월드컵로 12길 34");
const hp = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"';
fs.writeFileSync(path.join(p.원본, "상담일지.hwpx"), E.zip([
  ["mimetype", "application/hwp+zip"],
  ["Contents/section0.xml", `<?xml version="1.0"?><hs:sec ${hp}><hp:p><hp:run><hp:t>최민준 씨 이메일 minjun@example.com</hp:t></hp:run></hp:p><hp:p><hp:run><hp:t>연락처 </hp:t></hp:run><hp:run><hp:t>02-345-6789</hp:t></hp:run></hp:p></hs:sec>`],
]));
fs.writeFileSync(path.join(p.원본, "옛문서.hwp"), "x");
fs.writeFileSync(path.join(p.원본, "메모만.txt"), "- 한가람: 월세 체납. 가람이는 다음 주 재상담.\n지아 학생은 구청 담당자와 연결.\n담당 학생과 신규 학생 모두 참석\n부산 해운대구 중앙로 45번길 6-1, 101동 202호");
const r = E.mask(root);
const masked = fs.readdirSync(p.가명);
const all = masked.map((f) => fs.readFileSync(path.join(p.가명, f), "utf8")).join("\n");
ok(masked.includes("사례회의록.txt") && masked.includes("상담일지.txt"), "docx, hwpx 를 txt 가명자료로 저장");
ok(!masked.some((f) => f.startsWith("옛문서")), "hwp 는 가명자료로 옮기지 않음");
for (const v of ["박지우", "010-1234-5678", "080101-4123456", "월드컵로 12길 34", "최민준", "minjun@example.com", "02-345-6789", "김하늘", "하늘이", "정민호", "010-7777-8888", "110-234-567890", "한가람", "가람이", "지아 학생", "12길 34", "45번길", "202호"])
  ok(!all.includes(v), `원래 값이 가명자료에 남지 않음: ${v}`);
ok(all.includes("서울 마포구") && all.includes("부산 해운대구"), "주소는 시군구까지 남김");
ok(all.includes("담당 학생과 신규 학생"), "흔한 낱말은 이름으로 보지 않음");
const review = fs.readFileSync(p.검수표, "utf8");
ok(review.includes("옛문서.hwp") && review.includes("hwpx"), "hwp 는 검수표에 형식 바꾸기 안내");
ok(r.review > 0, "검수 항목 개수 반환");

// ---- 2. 결과 되돌리기 + 워드 파일 ----
const tok = Object.entries(E.loadStore(p).표).find(([, v]) => v === "박지우")[0];
fs.writeFileSync(path.join(p.결과, "보고서.md"), `# 사례 요약\n${tok} 학생은 다음 주 재상담 예정입니다.`);
E.restore(root);
ok(fs.readFileSync(path.join(p.복원, "보고서.md"), "utf8").includes("박지우 학생은"), "md 결과를 원래 이름으로 되돌림");
ok(fs.existsSync(path.join(p.복원, "보고서.docx")), "워드 파일 함께 생성");
ok(E.readDocText(path.join(p.복원, "보고서.docx")).includes("박지우 학생은"), "워드 파일 내용 확인");

// ---- 3. 지킴이 ----
const guard = (input) => spawnSync("node", [GUARD], { input: JSON.stringify(input), env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: "utf8" }).status;
const tool = (tool_name, tool_input) => guard({ hook_event_name: "PreToolUse", tool_name, tool_input });
const nfd = path.join(root, "개인정보_금고", "대응표.json").normalize("NFD");
ok(tool("Read", { file_path: path.join(p.원본, "사례메모.txt") }) === 2, "원본 Read 막음");
ok(tool("Read", { file_path: nfd }) === 2, "자모로 풀린(NFD) 경로도 막음");
ok(tool("Bash", { command: "cat 개인*/*.txt" }) === 2, "와일드카드 우회 막음");
ok(tool("Bash", { command: "python3 -c \"import os;print(os.listdir('.'))\"" }) === 2, "스크립트로 폴더 목록 읽기 막음");
ok(tool("Bash", { command: "gws gmail users messages list" }) === 2, "gws 직접 실행 막음");
ok(tool("Grep", { pattern: "김" }) === 2, "폴더 지정 없는 검색 막음");
ok(tool("mcp__claude_ai_Gmail__get_thread", {}) === 2, "Gmail 커넥터 읽기 막음");
ok(tool("Read", { file_path: path.join(p.가명, "사례메모.txt") }) === 0, "가명자료 Read 허용");
ok(tool("Grep", { pattern: "인물", path: "가명자료" }) === 0, "가명자료 검색 허용");
ok(tool("mcp__plugin_pii-vault_pii-vault__vault_read", { file: "x" }) === 0, "금고 도구 허용");
const prompt = (t) => guard({ hook_event_name: "UserPromptSubmit", prompt: t });
ok(prompt("080101-4123456 학생 상담 정리해 줘") === 2, "대화창 주민번호 막음");
ok(prompt("010-9999-0000 으로 연락해 줘") === 2, "대화창 휴대전화 막음");
ok(prompt("[인물001] 학생 보고서 2026-11-12 기준으로 써 줘") === 0, "가명, 날짜는 통과");
ok(prompt("생계비는 110-234-567890 계좌로") === 2, "대화창 계좌번호 막음");
const ss = spawnSync("node", [GUARD], { input: JSON.stringify({ hook_event_name: "SessionStart" }), env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: "utf8" });
ok(ss.status === 0 && ss.stdout.includes("additionalContext"), "세션 시작 안내");
const other = fs.mkdtempSync(path.join(os.tmpdir(), "금고없음-"));
ok(spawnSync("node", [GUARD], { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "개인정보_원본/a" } }), env: { ...process.env, CLAUDE_PROJECT_DIR: other }, encoding: "utf8" }).status === 0, "금고 없는 프로젝트는 통과");

// ---- 3-2. 1단계: 자동 가명본, 대화창 가명 안내, 답 되돌리기 ----
const outside = fs.mkdtempSync(path.join(os.tmpdir(), "받은자료-"));
fs.writeFileSync(path.join(outside, "메모.txt"), "윤서아 학생 연락처 010-2222-3333, 2026-11-12 상담");
fs.copyFileSync(path.join(KIT, "상담기록.xlsx"), path.join(outside, "상담기록.xlsx"));
const run = (input) => spawnSync("node", [GUARD], { input: JSON.stringify(input), env: { ...process.env, CLAUDE_PROJECT_DIR: root, PII_VAULT_NO_OPEN: "1" }, encoding: "utf8" });
const rd = run({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: path.join(outside, "메모.txt") } });
let redirected = "";
try { redirected = JSON.parse(rd.stdout).hookSpecificOutput.updatedInput.file_path; } catch {}
ok(rd.status === 0 && redirected.includes("자동열람"), "밖의 텍스트 파일 Read를 가명본으로 돌림");
const auto = redirected && fs.existsSync(redirected) ? fs.readFileSync(redirected, "utf8") : "";
ok(auto && !auto.includes("윤서아") && !auto.includes("010-2222-3333"), "가명본에 원래 값 없음");
ok(auto.includes("2026-11-12"), "날짜는 계좌번호로 바꾸지 않음");
ok(tool("Read", { file_path: path.join(outside, "상담기록.xlsx") }) === 2, "엑셀 Read는 vault_read_file 안내");
ok(tool("Read", { file_path: path.join(outside, "스캔.pdf") }) === 2, "pdf Read 막음");
ok(tool("Bash", { command: `cat ${path.join(outside, "메모.txt")}` }) === 2, "셸로 자료 파일 읽기 막음");
const pr = run({ hook_event_name: "UserPromptSubmit", prompt: "윤서아 학생한테 보낼 안내문 써 줘" });
ok(pr.status === 2 && pr.stderr.includes("[인물") && !pr.stderr.split("\n\n")[1].includes("윤서아"), "대화창 이름을 막고 가명 문장 보여 줌");
ok(run({ hook_event_name: "UserPromptSubmit", prompt: "가명자료 폴더 파일 목록 보여 줘" }).status === 0, "개인정보 없는 질문은 통과");
ok(run({ hook_event_name: "UserPromptSubmit", prompt: "이번 주에 연락할 학생과 도와줄 선생님, 파일에 있는 학생, 표를 읽고 학생 수 정리해 줘" }).status === 0, "꾸밈말(연락할, 도와줄)은 이름으로 보지 않음");
const tok2 = Object.entries(E.loadStore(p).표).find(([, v]) => v === "윤서아")[0];
const tr = path.join(outside, "대화.jsonl");
fs.writeFileSync(tr, [
  { type: "user", message: { role: "user", content: `${tok2} 학생 안내문 써 줘` } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: `${tok2} 학생에게 보낼 안내문입니다.` }] } },
].map((x) => JSON.stringify(x)).join("\n"));
run({ hook_event_name: "Stop", transcript_path: tr });
const view = path.join(p.복원, "대화_보기.html");
ok(fs.existsSync(view) && fs.readFileSync(view, "utf8").includes("윤서아 학생에게 보낼 안내문"), "답을 원래 이름으로 보기 화면에 씀");
const proxyRun = spawnSync("node", [GUARD], { input: JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: "윤서아 학생" }), env: { ...process.env, CLAUDE_PROJECT_DIR: root, PII_VAULT_PROXY: "1" }, encoding: "utf8" });
ok(proxyRun.status === 0, "중계 모드에서는 대화창을 막지 않음");

// ---- 4. MCP 서버: 원래 값이 응답에 나오지 않음 ----
function rpc(msgs) {
  return new Promise((res) => {
    const c = spawn("node", [SERVER], { env: { ...process.env, PII_VAULT_DIR: root } });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    msgs.forEach((m, i) => c.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...m }) + "\n"));
    setTimeout(() => { c.kill(); res(out.trim().split("\n").map((l) => JSON.parse(l))); }, 800);
  });
}
const call = (name, args = {}) => ({ method: "tools/call", params: { name, arguments: args } });
rpc([{ method: "initialize", params: {} }, { method: "tools/list" }, call("vault_mask"), call("vault_read", { file: "사례회의록.txt" }), call("vault_status"), call("vault_restore"), call("vault_finish", { confirm: "네" }), call("vault_read_file", { path: path.join(outside, "상담기록.xlsx") })]).then((res) => {
  const text = JSON.stringify(res);
  ok(res[1].result.tools.length === 14, "도구 14개");
  for (const v of ["박지우", "010-1234-5678", "080101-4123456", "김하늘"]) ok(!text.includes(v), `서버 응답에 원래 값 없음: ${v}`);
  ok(res[6].result.isError, "확인 문구 없이는 지우지 않음");
  ok(!res[7].result.isError && res[7].result.content[0].text.includes("[인물"), "vault_read_file 로 엑셀 가명본 읽기");
  return rpc([call("vault_finish", { confirm: "지웁니다", keep_restored: false })]);
}).then(() => {
  const left = ["원본", "가명", "결과", "복원"].map((k) => fs.readdirSync(p[k]).filter((f) => !f.startsWith(".")).length);
  ok(left.every((n) => n === 0) && !fs.existsSync(p.대응표), "마치기: 원본, 대응표, 가명자료, 결과 모두 삭제");
  return proxyTests();
}).then(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
  console.log(`\n통과 ${pass}개, 실패 ${fail}개`);
  process.exit(fail ? 1 : 0);
});

// ---- 5. 2단계: 중계 프로그램 (가짜 AI 서버) ----
function proxyTests() {
  const http = require("http");
  const vroot = fs.mkdtempSync(path.join(os.tmpdir(), "중계시험-"));
  E.init(vroot);
  let seen = "";
  const sse = (o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`;
  const fake = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
      seen += b;
      const tok = (b.match(/\[인물\d{3}\]/) || ["[인물001]"])[0];
      const tel = (b.match(/\[연락처\d{3}\]/) || ["[연락처001]"])[0];
      res.writeHead(200, { "content-type": "text/event-stream" });
      const events = [
        sse({ type: "message_start", message: { content: [] } }),
        sse({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }),
        sse({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: `${tok} 생각` } }),
        sse({ type: "content_block_stop", index: 0 }),
        sse({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }),
        sse({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: `안내: ${tok.slice(0, 4)}` } }),
        sse({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: `${tok.slice(4)} 학생, ${tel}` } }),
        sse({ type: "content_block_stop", index: 1 }),
        sse({ type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "t1", name: "Write", input: {} } }),
        sse({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: `{"content":"${tok.slice(0, 2)}` } }),
        sse({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: `${tok.slice(2)} 학생"}` } }),
        sse({ type: "content_block_stop", index: 2 }),
        sse({ type: "message_stop" }),
      ].join("");
      // 사건 경계와 상관없이 잘게 잘라 보냅니다
      let i = 0; const step = () => { if (i >= events.length) return res.end(); res.write(events.slice(i, i + 37)); i += 37; setImmediate(step); }; step();
    });
  });
  return new Promise((done) => fake.listen(0, "127.0.0.1", () => {
    process.env.PII_VAULT_UPSTREAM = `http://127.0.0.1:${fake.address().port}`;
    delete require.cache[require.resolve("../plugin/proxy/proxy.js")];
    const { createProxy } = require("../plugin/proxy/proxy.js");
    const px = createProxy(vroot);
    px.listen(0, "127.0.0.1", () => {
      const body = JSON.stringify({ stream: true, system: [{ type: "text", text: "오늘은 2026-11-12" }], messages: [
        { role: "user", content: "한소망 학생(010-5555-6666)에게 안내 문자를 써 줘" },
        { role: "assistant", content: [{ type: "thinking", thinking: "한소망 생각", signature: "sig" }, { type: "tool_use", id: "x", name: "Bash", input: { command: "echo 한소망" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "한소망" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] },
      ] });
      const req = http.request({ host: "127.0.0.1", port: px.address().port, path: "/v1/messages?beta=true", method: "POST", headers: { "content-type": "application/json", authorization: "Bearer x" } }, (res) => {
        let got = ""; res.setEncoding("utf8"); res.on("data", (d) => (got += d)); res.on("end", () => {
          const sent = JSON.parse(seen);
          ok(!seen.includes("010-5555-6666") && !sent.messages[0].content.includes("한소망"), "중계: 서버로 가는 대화에 원래 값 없음");
          ok(!JSON.stringify(sent.messages[1].content[1]).includes("한소망") && !JSON.stringify(sent.messages[2].content[0]).includes("한소망"), "중계: 도구 입력, 도구 결과도 가명");
          ok(sent.messages[1].content[0].thinking === "한소망 생각", "중계: 생각 과정(서명 있음)은 그대로 둠");
          ok(sent.messages[2].content[1].type === "text" && !seen.includes("AAAA"), "중계: 그림은 보내지 않음");
          ok(seen.includes("2026-11-12"), "중계: 날짜는 그대로");
          const text = got.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))).filter((d) => d.delta && d.delta.type === "text_delta").map((d) => d.delta.text).join("");
          const tool = got.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))).filter((d) => d.delta && d.delta.type === "input_json_delta").map((d) => d.delta.partial_json).join("");
          ok(text === "안내: 한소망 학생, 010-5555-6666", "중계: 조각난 가명도 원래 값으로 되돌림 (" + text + ")");
          ok(JSON.parse(tool).content === "한소망 학생", "중계: 도구 입력도 원래 값으로 되돌림");
          ok(/\[인물\d{3}\] 생각/.test(got), "중계: 받은 생각 과정은 그대로");
          px.close(); fake.close(); fs.rmSync(vroot, { recursive: true, force: true }); done();
        });
      });
      req.end(body);
    });
  }));
}
