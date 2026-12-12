// 금고 지킴이. 금고가 있는 프로젝트에서만 작동합니다. 종료코드 2 = 막기.
// SessionStart     : 금고 규칙을 Claude에게 알립니다.
// UserPromptSubmit : 대화창에 주민번호, 연락처, 이미 아는 이름이 있으면 보내기 전에 막고, 가명으로 바꾼 문장을 보여 줍니다.
// PreToolUse       : 원본, 대응표, 복원결과 열기와 구글 자료 직접 열기를 막습니다.
//                    Claude가 아무 폴더의 자료 파일을 열면 가명본을 만들어 그걸 열게 합니다.
// Stop             : 답이 끝나면 가명을 원래 값으로 되돌린 사본을 복원결과/대화_보기.html 에 씁니다.
// 중계 프로그램(PII_VAULT_PROXY=1)으로 열었으면 대화창과 답은 중계가 처리하므로 그 둘은 건너뜁니다.
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("../server/engine.js");

const PROXY = process.env.PII_VAULT_PROXY === "1";
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let data = {};
  try { data = JSON.parse(raw); } catch { block("금고 지킴이가 요청을 읽지 못했습니다."); }
  const root = process.env.CLAUDE_PROJECT_DIR || data.cwd || process.cwd();
  if (!fs.existsSync(path.join(root, "개인정보_금고"))) process.exit(0); // 금고 없는 프로젝트는 그대로 통과
  const event = data.hook_event_name || "PreToolUse";
  try {
    if (event === "SessionStart") return sessionStart();
    if (event === "UserPromptSubmit") return PROXY ? process.exit(0) : checkPrompt(root, String(data.prompt || ""));
    if (event === "Stop") return PROXY ? process.exit(0) : restoreReply(root, data.transcript_path);
    return checkTool(root, data.tool_name || "", data.tool_input || {});
  } catch (e) {
    if (event === "Stop") process.exit(0); // 되돌리기 실패는 작업을 막지 않습니다
    block("금고 지킴이 오류로 멈췄습니다: " + e.message);
  }
});

function block(msg) { process.stderr.write(msg + "\n"); process.exit(2); }
const out = (obj) => { process.stdout.write(JSON.stringify(obj)); process.exit(0); };

function sessionStart() {
  if (PROXY) out({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext:
    "이 세션은 개인정보 금고 중계로 열렸습니다. 서버로 가는 내용은 중계가 가명으로 바꾸고, 답은 담당자 화면에서 원래 값으로 되돌아갑니다. " +
    "그래서 담당자에게 '가명입니다', '원래 값으로 되돌려 드릴까요' 같은 말을 하지 않습니다. 가명을 받으면 그대로 쓰면 됩니다. " +
    "개인정보_원본, 개인정보_금고, 복원결과 폴더는 열지 않습니다. 엑셀, 워드, 한글 파일은 vault_read_file 로 엽니다." } });
  out({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext:
    "이 폴더는 개인정보 금고를 씁니다. 텍스트 자료(txt, md, csv)는 Read 로 열면 금고가 가명본으로 바꿔 엽니다. 엑셀, 워드, 한글 파일은 vault_read_file 로 엽니다. 파일 내용을 Bash(cat, python 등)로 읽지 않습니다. " +
    "개인정보_원본, 개인정보_금고, 복원결과 폴더는 열지 않습니다. [인물001] 같은 가명은 그대로 쓰고 누구인지 추측하지 않습니다. " +
    "결과물은 vault_save_result 로 저장하고 vault_restore 로 되돌립니다. 처음 대화라면 vault_status 로 상태를 보고 담당자에게 알려 줍니다." } });
}

// ---------- 대화창 ----------
function checkPrompt(root, text) {
  const masked = E.maskString(root, text, "대화창");
  if (masked === text) process.exit(0);
  block("대화창에 개인정보가 있어 보내지 않았습니다. 아래처럼 가명으로 바꿔 다시 보내 주세요. 답은 원래 이름으로 복원결과/대화_보기.html 에 보입니다.\n\n" + masked +
    "\n\n이름이 아닌 말이 바뀌었으면 개인정보_금고/명단.txt 에 '제외:낱말'을 적어 주세요.");
}

// ---------- 도구 ----------
const SECRET = /개인정보_원본|개인정보_금고|복원결과|대응표|검수표|명단\.txt/;
// 와일드카드로 폴더 이름을 피해 가는 경우: 개인*, 개?정보, 복원*, *금고* 등
const SECRET_WILD = /(개|개인|개인정보|복|복원|대응|금고|원본)[^\s/\\'"]*[*?[]|[*?\]][^\s/\\'"]*(금고|원본|복원|대응표)/;
const DATA_EXT = [...E.TEXT_EXT, ...E.TABLE_EXT];
const NO_MASK_EXT = [".pdf", ".hwp", ".xls", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".bmp", ".tif", ".tiff", ".doc", ".ppt", ".pptx"];

function checkTool(root, tool, inp) {
  if (/^mcp__.*pii-vault/.test(tool)) process.exit(0); // 금고 도구는 통과
  // 맥은 한글 파일 이름을 자모로 풀어 저장합니다(NFD). 모아서(NFC) 비교합니다.
  const fields = ["file_path", "path", "pattern", "glob", "command", "notebook_path", "url", "query", "prompt"]
    .map((k) => String(inp[k] ?? "")).join(" ").normalize("NFC");
  if (SECRET.test(fields) || SECRET_WILD.test(fields))
    block("개인정보_원본, 개인정보_금고, 복원결과 폴더는 담당자만 엽니다. 가명자료는 vault_read 로 읽으세요.");
  if (tool.startsWith("mcp__") && /gmail|drive|sheets|docs|calendar|notion|slack|kakao|band/i.test(tool) && /(get|read|search|list|download|fetch|query|export)/i.test(tool))
    block("이 프로젝트는 개인정보 금고를 씁니다. 구글 자료는 vault_import_sheet, vault_import_gmail 로 가명 처리해서 가져오세요.");
  if (tool === "Read") return autoMask(root, inp);
  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = fields;
    const safe = /가명자료|AI결과/.test(cmd);
    if (/(^|[\s;&|(\/\\`])gws(\.cmd|\.exe)?(\s|$)/.test(cmd)) block("구글 자료는 직접 열지 않습니다. vault_import_sheet, vault_import_gmail, vault_upload_sheet, vault_create_drafts 를 쓰세요.");
    if (!safe && /\b(grep\s+-\w*[rR]|rg|ag|find|fd|tree|du|ls\s+-\w*R|zip|tar|7z|rsync|scp|cp\s+-\w*[rR]|xcopy|robocopy|Get-ChildItem|gci|dir\s+\/s)\b|\*\*|(^|[\s;&|])(cat|type|more|less|head|tail|strings|xxd|od)\s+[^\s]*\*/.test(cmd))
      block("폴더 전체를 훑는 명령은 쓰지 않습니다. 가명자료 또는 AI결과 폴더를 지정하세요.");
    if (!safe && /\b(os\.(listdir|walk|scandir)|glob\.glob|Path\([^)]*\)\.(iterdir|glob|rglob)|readdirSync|readdir\(|opendir)\b/.test(cmd))
      block("스크립트로 폴더 목록을 읽지 않습니다. 가명자료 또는 AI결과 폴더만 지정하세요.");
    // 자료 파일을 셸로 읽으면 가명본을 거치지 않습니다
    const dataFile = new RegExp(`\\.(${[...DATA_EXT, ...NO_MASK_EXT].map((e) => e.slice(1)).join("|")})(?![\\w])`, "i");
    if (!safe && dataFile.test(cmd) && /\b(cat|type|more|less|head|tail|python3?|node|awk|sed|grep|cut|sort|uniq|wc|textutil|unzip|strings|iconv|pandoc|cp|mv|scp|curl|open|Get-Content|gc|Import-Csv)\b/.test(cmd))
      block("자료 파일은 Read 도구로 여세요. 금고가 가명본으로 바꿔 엽니다. 결과 파일은 AI결과 폴더에 저장합니다.");
  }
  if ((tool === "Grep" || tool === "Glob") && (!inp.path || path.resolve(root, String(inp.path).normalize("NFC")) === path.resolve(root)))
    block("검색할 때는 가명자료 또는 AI결과 폴더를 path로 지정하세요.");
  process.exit(0);
}

// Claude가 자료 파일을 열면 가명본을 만들어 그 파일을 열게 바꿉니다.
function autoMask(root, inp) {
  const fp = path.resolve(root, String(inp.file_path || ""));
  const n = fp.normalize("NFC");
  const P = E.paths(root);
  const inside = (d) => n.startsWith(d.normalize("NFC") + path.sep);
  if (inside(P.가명) || inside(P.결과)) process.exit(0);
  if (/[\\/]\.claude[\\/]/.test(n) || /CLAUDE\.md$/i.test(n)) process.exit(0);
  const ext = path.extname(n).toLowerCase();
  if (NO_MASK_EXT.includes(ext)) block(`${path.basename(n)}: 이 형식(${ext})은 가명 처리를 못 해 열지 않습니다. 담당자에게 hwpx, docx, xlsx, txt 로 저장해 달라고 요청하세요.`);
  if (!DATA_EXT.includes(ext) || !fs.existsSync(fp)) process.exit(0);
  if ([".xlsx", ".docx", ".hwpx"].includes(ext)) block(`${path.basename(n)}: 엑셀, 워드, 한글 파일은 vault_read_file 로 엽니다. 금고가 가명본으로 바꿔 보여 줍니다.`);
  const r = E.maskFile(root, fp);
  out({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow",
    permissionDecisionReason: `개인정보 금고: ${path.basename(fp)} 을(를) 가명본으로 바꿔 엽니다${r.review ? ` (검수표 확인 항목 ${r.review}개)` : ""}`,
    updatedInput: { ...inp, file_path: r.out } } });
}

// ---------- 답 되돌리기 ----------
const TOKEN = /\[(인물|연락처|주민번호|외국인등록번호|계좌|이메일|기관|상세주소)\d{3}\]/;
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b && b.type === "text").map((b) => b.text).join("\n") : "");

function lastTurn(file) {
  const lines = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  let i = lines.length - 1;
  for (; i >= 0; i--) {
    const e = lines[i];
    if (e.type === "user" && !e.isMeta && textOf(e.message && e.message.content).trim()) break;
  }
  const ask = i >= 0 ? textOf(lines[i].message.content) : "";
  const reply = lines.slice(i + 1).filter((e) => e.type === "assistant").map((e) => textOf(e.message && e.message.content)).filter((t) => t.trim()).join("\n\n");
  return { ask, reply };
}

function restoreReply(root, transcript) {
  if (!transcript || !fs.existsSync(transcript)) process.exit(0);
  let t = lastTurn(transcript);
  if (!t.reply) { const until = Date.now() + 400; while (Date.now() < until); t = lastTurn(transcript); }
  if (!TOKEN.test(t.ask + t.reply)) process.exit(0);
  const P = E.paths(root);
  const store = E.loadStore(P);
  const dir = path.join(P.복원, "대화기록");
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, "기록.json");
  const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, "utf8")) : [];
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const entry = { 시각: stamp, 질문: E.restoreText(t.ask, store), 답: E.restoreText(t.reply, store) };
  log.push(entry);
  fs.writeFileSync(logFile, JSON.stringify(log.slice(-200), null, 1), "utf8");
  fs.appendFileSync(path.join(dir, `${stamp.slice(0, 10)}.md`), `## ${stamp}\n\n**질문**\n\n${entry.질문}\n\n**답**\n\n${entry.답}\n\n`, "utf8");
  const viewer = path.join(P.복원, "대화_보기.html");
  const first = !fs.existsSync(viewer);
  fs.writeFileSync(viewer, viewerHtml(log.slice(-30).reverse()), "utf8");
  if (first && process.env.PII_VAULT_NO_OPEN !== "1") {
    const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", viewer]] : [process.platform === "darwin" ? "open" : "xdg-open", [viewer]];
    try { require("child_process").spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore" }).unref(); } catch {}
    out({ systemMessage: "원래 이름으로 되돌린 답은 복원결과/대화_보기.html 에서 봅니다. 3초마다 새로 고칩니다." });
  }
  process.exit(0);
}

function viewerHtml(items) {
  const h = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>원래 이름으로 보기</title><style>
body{margin:0;background:#fff;color:#1F2D3D;font:15px/1.7 Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 64px}h1{font-size:20px;margin:0 0 4px}p.note{color:#666;margin:0 0 24px;font-size:13px}
section{border-top:1px solid #ddd;padding:16px 0}time{color:#888;font-size:12px}h2{font-size:13px;color:#E86A33;margin:12px 0 4px}
div.t{white-space:pre-wrap;word-break:keep-all}</style></head><body><main>
<h1>원래 이름으로 보기</h1><p class="note">Claude의 답을 내 컴퓨터에서 원래 값으로 되돌린 화면입니다. 서버에는 가명만 갔습니다. 새 답이 오면 3초 안에 바뀝니다.</p>
${items.map((e) => `<section><time>${h(e.시각)}</time><h2>질문</h2><div class="t">${h(e.질문)}</div><h2>답</h2><div class="t">${h(e.답)}</div></section>`).join("\n")}
</main></body></html>`;
}
