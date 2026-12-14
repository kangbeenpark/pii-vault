// 개인정보 금고 엔진. 외부 패키지 없이 Node 기본 기능만 씁니다.
// 원래 값은 금고 폴더 밖으로 내보내지 않고, 함수 결과로는 개수만 돌려줍니다.
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIRS = { 원본: "개인정보_원본", 금고: "개인정보_금고", 가명: "가명자료", 결과: "AI결과", 복원: "복원결과" };

function paths(root) {
  const p = {};
  for (const [k, v] of Object.entries(DIRS)) p[k] = path.join(root, v);
  p.대응표 = path.join(p.금고, "대응표.json");
  p.명단 = path.join(p.금고, "명단.txt");
  p.검수표 = path.join(p.금고, "검수표.txt");
  return p;
}

function init(root) {
  const p = paths(root);
  for (const k of Object.keys(DIRS)) fs.mkdirSync(p[k], { recursive: true });
  if (!fs.existsSync(p.명단)) fs.writeFileSync(p.명단, "# 표에 없는 이름은 한 줄에 하나씩 적습니다.\n# 기관 이름은 기관:이름, 이름이 아닌 단어는 제외:단어\n", "utf8");
  const gi = path.join(root, ".gitignore");
  const rules = ["개인정보_원본/", "개인정보_금고/", "복원결과/"];
  const cur = fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : "";
  const add = rules.filter((r) => !cur.includes(r));
  if (add.length) fs.writeFileSync(gi, cur + (cur && !cur.endsWith("\n") ? "\n" : "") + add.join("\n") + "\n", "utf8");
  fs.writeFileSync(path.join(p.금고, ".pii-vault"), "이 폴더가 있으면 금고 지킴이가 작동합니다.\n", "utf8");
  return p;
}

function loadStore(p) {
  return fs.existsSync(p.대응표) ? JSON.parse(fs.readFileSync(p.대응표, "utf8")) : { 표: {}, 별칭: {} };
}
function saveStore(p, s) {
  fs.writeFileSync(p.대응표, JSON.stringify(s, null, 2), "utf8");
}
function restoreText(text, store) {
  const keys = Object.keys(store.표).sort((a, b) => b.length - a.length);
  for (const k of keys) text = text.split(k).join(store.표[k]);
  return text;
}

// ---------- 엑셀(xlsx) 읽기: zip을 직접 풉니다 ----------
function unzip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("엑셀 파일 형식이 아닙니다");
  const n = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nlen).toString("utf8");
    const lnlen = buf.readUInt16LE(local + 26), lelen = buf.readUInt16LE(local + 28);
    const data = buf.slice(local + 30 + lnlen + lelen, local + 30 + lnlen + lelen + csize);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    off += 46 + nlen + elen + clen;
  }
  return files;
}
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&");
function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function readXlsx(file) {
  const z = unzip(fs.readFileSync(file));
  const get = (n) => (z[n] ? z[n].toString("utf8") : "");
  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
  const rels = Object.fromEntries([...get("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target")]));
  const sheets = {};
  for (const sm of get("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const m = [null, attr(sm[0], "name"), attr(sm[0], "r:id")];
    let target = rels[m[2]] || "";
    target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    const rows = [];
    for (const r of get(target).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = (c[1].match(/r="([A-Z]+\d+)"/) || [])[1];
        const t = (c[1].match(/t="(\w+)"/) || [])[1];
        const body = c[2] || "";
        let v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (t === "s") v = shared[+v];
        else if (t === "inlineStr") v = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join("");
        else if (v !== undefined) v = unxml(v);
        row[ref ? colIndex(ref) : row.length] = v ?? "";
      }
      rows.push(Array.from(row, (x) => x ?? ""));
    }
    sheets[unxml(m[1])] = rows;
  }
  if (!Object.keys(sheets).length) throw new Error("시트를 찾지 못했습니다");
  return sheets;
}


// ---------- 워드(docx), 한글(hwpx) 본문 읽기 ----------
function readDocText(file) {
  const z = unzip(fs.readFileSync(file));
  const ext = path.extname(file).toLowerCase();
  const paraText = (xml, p, t) => [...xml.matchAll(new RegExp(`<${p}\\b[^>]*>([\\s\\S]*?)<\\/${p}>`, "g"))]
    .map((m) => [...m[1].matchAll(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)<\\/${t}>`, "g"))].map((x) => unxml(x[1].replace(/<[^>]+>/g, ""))).join(""));
  if (ext === ".docx") {
    const x = z["word/document.xml"];
    if (!x) throw new Error("워드 본문을 찾지 못했습니다");
    return paraText(x.toString("utf8"), "w:p", "w:t").join("\n");
  }
  const secs = Object.keys(z).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  if (!secs.length) throw new Error("한글 본문을 찾지 못했습니다");
  return secs.map((n) => paraText(z[n].toString("utf8"), "hp:p", "hp:t").join("\n")).join("\n");
}

// ---------- 워드(docx) 쓰기: 문단만 담은 간단한 문서 ----------
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, text] of entries) {
    const nb = Buffer.from(name, "utf8"), raw = Buffer.from(text, "utf8"), data = zlib.deflateRawSync(raw), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, nb, data); centrals.push(c, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}
const xesc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function writeDocx(file, text) {
  const run = (t, b, big = b) => `<w:r><w:rPr><w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕"/>${b ? "<w:b/>" : ""}<w:sz w:val="${big ? 26 : 21}"/></w:rPr><w:t xml:space="preserve">${xesc(t)}</w:t></w:r>`;
  const para = (t, b) => `<w:p><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr>${t ? run(t, b) : ""}</w:p>`;
  const cellsOf = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim().replace(/\*\*/g, ""));
  const B = '<w:tblBorders>' + ["top", "left", "bottom", "right", "insideH", "insideV"].map((k) => `<w:${k} w:val="single" w:sz="4" w:color="999999"/>`).join("") + "</w:tblBorders>";
  const table = (rows) => `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${B}<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    rows.map((r, i) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr>${i === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/>' : ""}</w:tcPr><w:p>${c ? run(c, i === 0, false) : ""}</w:p></w:tc>`).join("")}</w:tr>`).join("") + "</w:tbl>" + para("", false);
  const lines = text.replace(/\r/g, "").split("\n");
  let paras = "";
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\|/.test(lines[i])) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(cellsOf(lines[i])); i++; }
      i--;
      const w = Math.max(...rows.map((r) => r.length));
      paras += table(rows.map((r) => [...r, ...Array(w - r.length).fill("")]));
      continue;
    }
    const h = lines[i].match(/^#{1,6}\s+(.*)/);
    paras += para((h ? h[1] : lines[i]).replace(/\*\*/g, ""), !!h);
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  fs.writeFileSync(file, zip([
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ["word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${paras}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr></w:body></w:document>`],
  ]));
}

// ---------- CSV ----------
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const toCsv = (rows) => "﻿" + rows.map((r) => r.map((v) => { v = v == null ? "" : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",")).join("\r\n") + "\r\n";

// ---------- 가명 처리 규칙 ----------
const COLUMN_RULES = [
  [["이름", "성명", "보호자", "담당자", "아동명", "대상자"], "인물"],
  [["주민", "외국인등록"], "주민번호"],
  [["연락처", "전화", "휴대폰", "핸드폰"], "연락처"],
  [["이메일", "메일"], "이메일"],
  [["계좌"], "계좌"],
  [["학교", "기관", "시설", "직장", "센터"], "기관"],
  [["생년월일", "생일"], "연도만"],
  [["주소", "거주지"], "시군구만"],
];
const ruleFor = (h) => { for (const [keys, kind] of COLUMN_RULES) if (keys.some((k) => String(h).includes(k))) return kind; return "본문"; };
const PATTERNS = [
  ["주민번호", /(?<!\d)\d{6}-?[1-4]\d{6}(?!\d)/g],
  ["외국인등록번호", /(?<!\d)\d{6}-?[5-8]\d{6}(?!\d)/g],
  ["연락처", /(?<!\d)01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)/g],
  ["연락처", /(?<!\d)0(?:2|[3-6][1-5])[-\s.)]?\d{3,4}[-\s.]?\d{4}(?!\d)/g],
  ["계좌", /(?<!\d)\d{2,6}-\d{2,6}-\d{2,8}(?!\d)/g],
  ["이메일", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  // 2026-12-14 평가(test/eval.js)에서 놓친 것. 생년월일은 "생, 출생"이 붙거나 "생년월일" 뒤일 때만(일반 날짜는 남김)
  ["생년월일", /(?<!\d)(?:19|20)\d{2}\s?[년.\-/]\s?\d{1,2}\s?[월.\-/]\s?\d{1,2}\s?일?(?=\s?(?:생|출생))/g],
  ["생년월일", /(?<=생년월일\s?[:：]?\s?)(?:19|20)?\d{2}\s?[년.\-/]?\s?\d{1,2}\s?[월.\-/]?\s?\d{1,2}\s?일?/g],
  ["차량번호", /(?<![\d가-힣])\d{2,3}\s?[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배하허호]\s?\d{4}(?!\d)/g],
];
const ADDRESS_DETAIL = /[가-힣0-9]+(?:로|길)(?:\s?\d+(?:-\d+)?번?길)?\s?\d+(?:-\d+)?(?:\s?\(\S+\))?(?:,?\s?\d+(?:동|호|층))*/g;
const SURNAMES = "김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경";
const HONORIFIC = "학생|씨|님|선생님|군|양|어머니|아버지|보호자|팀장|주임|대리|입니다|이에요|예요|드림|올림";
const UNKNOWN_NAME = new RegExp(`(?<![가-힣])([${SURNAMES}][가-힣]{2})(?=\\s?(?:${HONORIFIC}))`, "g");
const NAME_LEAD = new RegExp(`^[ \\t]*(?:[-*•·][ \\t]*|\\d+[.)][ \\t]*)?([${SURNAMES}][가-힣]{2})(?=\\s?[:(（,]|\\s?(?:이|가|는|은|을|를|의|에게|와|과|도)\\s)`, "gm");
const GIVEN_ONLY = /(?<![가-힣])([가-힣]{2})(?=\s?(?:학생|씨|(?:군|양)(?:[은는이가을를의도와과]|(?![가-힣]))))/g;
const NOT_NAME = new Set("담당 신규 해당 대상 기존 다른 모든 우리 여러 남자 여자 남학 여학 고등 중등 초등 중학 대학 재학 졸업 휴학 보호 시설 퇴소 자립 위탁 일반 전체 각각 학교 같은 친구 선배 후배 동생 이번 지난 다음 해외 외국 유학 장학 교환 전학 편입 입학 수강 참여 지원 연계 의뢰 사례 상담 접수 신청 문제 위기 담임 어린 나이 이전 현재 우리 그분 이분 저분 두명 세명 한명 미성".split(" "));
const REVIEW_WORDS = /[가-힣]{2,}(?:구청|군청|시청|주민센터|행정복지센터|학교|쉼터|보육원|그룹홈|아동센터|복지관|병원|교회)/g;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function excelYear(v) {
  const s = String(v);
  const m = s.match(/(19|20)\d{2}/);
  if (m) return `${m[0]}년생`;
  if (/^\d{4,5}(\.\d+)?$/.test(s)) return `${new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000).getUTCFullYear()}년생`;
  return "[생년월일 삭제]";
}

// 성으로 시작하는 흔한 세 글자 낱말. 이름으로 보지 않습니다.
const NOT_NAME3 = new Set(("연락처 신청일 신청서 신청인 신청자 주소지 기관명 이메일 기준일 작성일 작성자 접수일 처리일 담당자 지원금 지원액 지원일 " +
  "생년월 연령대 연도별 장학금 정보를 이번주 한국어 사용자 시작일 종료일 마감일 진행중 구분란 고등학 중학교 초등학 대학교 전화번 " +
  "문의처 문서명 파일명 경로명 기타란 비고란 소득액 이용자 대상자 보호자 안내문 공지문 결과물 제목란 유형별 지역별 기관별 " +
  "주민번 계좌번 은행명 예금주 성별란 나이는 이름은 이름이 이름을 한부모 조부모 정보가 정보는 정리한 정리해 안내해 오늘은 " +
  "이번에 이번달 지난달 다음달 임대료 관리비 우선순 방문일 상담일 상담자 상담사 기록일 기록자 장애인 노인이 아동이 최근에 최대한 최소한").split(" "));
// 동사, 형용사 꼴로 끝나는 낱말 (읽고, 있는, 연락할, 도와줄 등)
const VERB_END = /[고는던할될갈볼줄올낼쓸릴킬며면게니다까]$/;
const isDate = (s) => /^(19|20)\d{2}-\d{1,2}-\d{1,2}$/.test(s);

// 가명 처리기. 대응표와 명단을 읽어 두고, 파일, 대화창, 중계에서 함께 씁니다.
function createMasker(root) {
  const p = init(root);
  const store = loadStore(p);
  const table = store.표, alias = store.별칭;
  const reverse = new Map(Object.entries(table).map(([k, v]) => [v, k]));
  const names = new Set(), orgs = new Set(), excluded = new Set(), review = [];
  let added = 0;
  const token = (kind, value) => {
    value = String(value).trim();
    if (reverse.has(value)) return reverse.get(value);
    const n = Object.keys(table).filter((k) => k.startsWith(`[${kind}`)).length + 1;
    const k = `[${kind}${String(n).padStart(3, "0")}]`;
    table[k] = value; reverse.set(value, k); added++;
    return k;
  };
  const registerName = (n) => {
    n = String(n).trim();
    if (!n || excluded.has(n)) return;
    if (/^[가-힣]{2,4}$/.test(n)) {
      names.add(n);
      const t = token("인물", n);
      if (n.length === 3 && !alias[n.slice(1)]) alias[n.slice(1)] = t;
    } else if (/^[가-힣]{2,}( [가-힣]{2,}){1,3}$/.test(n)) {
      names.add(n);
      const t = token("인물", n);
      for (const part of n.split(" ")) if (!alias[part]) alias[part] = t;
    }
  };
  // "연락할 학생", "도와줄 선생님"처럼 꾸밈말로 끝나는 낱말은 이름으로 보지 않습니다
  const isNotName = (n) => excluded.has(n) || NOT_NAME3.has(n) || VERB_END.test(n);
  const maskText = (text, where) => {
    for (const [kind, re] of PATTERNS) text = text.replace(re, (m) => (kind === "계좌" && isDate(m) ? m : token(kind, m)));
    text = text.replace(ADDRESS_DETAIL, (m) => token("상세주소", m));
    for (const o of [...orgs].sort((a, b) => b.length - a.length)) if (text.includes(o)) text = text.split(o).join(token("기관", o));
    for (const n of [...names].sort((a, b) => b.length - a.length)) if (text.includes(n)) text = text.split(n).join(token("인물", n));
    text = text.replace(UNKNOWN_NAME, (m, n) => {
      if (alias[n] || names.has(n) || isNotName(n)) return m;
      review.push(`이름 후보 | ${n} | ${where} | 가명으로 바꿨습니다. 이름이 아니면 명단.txt에 제외:${n} 추가`);
      names.add(n);
      return token("인물", n);
    });
    for (const [short, t] of Object.entries(alias).sort((a, b) => b[0].length - a[0].length)) {
      if (excluded.has(short) || !text.includes(short)) continue;
      text = text.replace(new RegExp(`(?<![가-힣])${esc(short)}(?=(?:이|가|는|은|을|를|의|에게|이는|이가|이를|이의|이도|\\s?학생|\\s?씨|\\s?님)|(?![가-힣]))`, "g"), t);
    }
    text = text.replace(GIVEN_ONLY, (m, n) => {
      if (NOT_NAME.has(n) || excluded.has(n) || VERB_END.test(n)) return m;
      if (alias[n]) return alias[n];
      review.push(`이름 후보(성 없음) | ${n} | ${where} | 가명으로 바꿨습니다. 이름이 아니면 명단.txt에 제외:${n} 추가`);
      alias[n] = token("인물", n);
      return alias[n];
    });
    for (const m of text.matchAll(REVIEW_WORDS)) review.push(`남은 기관명 | ${m[0]} | ${where} | 사람을 알아볼 수 있으면 명단.txt에 기관:${m[0]} 추가`);
    return text;
  };
  const maskCell = (v, kind, where) => {
    if (v == null || String(v).trim() === "") return v;
    if (["인물", "주민번호", "연락처", "이메일", "계좌", "기관"].includes(kind)) return token(kind, v);
    if (kind === "연도만") return excelYear(v);
    if (kind === "시군구만") { const parts = String(v).split(/\s+/); return parts.length >= 2 ? parts.slice(0, 2).join(" ") : "[주소 삭제]"; }
    return maskText(String(v), where);
  };
  // 본문을 미리 훑어 성+이름을 등록합니다. 두 글자 이름만 부르는 경우도 같은 가명으로 묶입니다.
  const prescan = (body, where) => {
    for (const re of [UNKNOWN_NAME, NAME_LEAD]) for (const m of body.matchAll(re)) {
      const n = m[1];
      if (names.has(n) || isNotName(n)) continue;
      review.push(`이름 후보 | ${n} | ${where} | 가명으로 바꿨습니다. 이름이 아니면 명단.txt에 제외:${n} 추가`);
      registerName(n);
    }
  };
  // 표 머리글로 이름, 기관 칸을 찾아 등록합니다.
  const registerTable = (rows) => {
    if (!rows.length) return;
    const kinds = rows[0].map(ruleFor);
    for (const r of rows.slice(1)) r.forEach((v, i) => {
      if (!v) return;
      if (kinds[i] === "인물") registerName(v);
      if (kinds[i] === "기관") orgs.add(String(v).trim());
    });
  };
  const maskTable = (rows, where) => {
    const kinds = rows[0].map(ruleFor);
    return [rows[0], ...rows.slice(1).map((r, i) => r.map((v, j) => maskCell(v, kinds[j], `${where} ${i + 2}행`)))];
  };

  const listLines = fs.existsSync(p.명단) ? fs.readFileSync(p.명단, "utf8").split(/\r?\n/).map((l) => l.trim()) : [];
  for (const l of listLines) if (l.startsWith("제외:")) excluded.add(l.slice(3).trim());
  for (const [k, v] of Object.entries(table)) {
    if (k.startsWith("[인물") && !excluded.has(v)) names.add(v);
    if (k.startsWith("[기관")) orgs.add(v);
  }
  for (const l of listLines) {
    if (!l || l.startsWith("#") || l.startsWith("제외:")) continue;
    if (l.startsWith("기관:")) orgs.add(l.slice(3).trim()); else registerName(l);
  }
  const save = () => saveStore(p, store);
  return { p, store, review, names, orgs, registerName, registerTable, maskTable, maskText, maskCell, prescan, save, added: () => added };
}

// 검수표에 항목을 덧붙입니다 (자동 가명본, 대화창, 중계에서 나온 항목).
function appendReview(p, items, source) {
  items = [...new Set(items)];
  if (!items.length) return 0;
  const head = fs.existsSync(p.검수표) ? "" : "가명 처리 검수표\n담당자가 직접 확인합니다. 이 파일은 AI에게 보여 주지 않습니다.\n고칠 것이 있으면 명단.txt 를 고친 뒤 가명 처리를 다시 합니다.\n\n종류 | 값 | 위치 | 할 일\n";
  const old = fs.existsSync(p.검수표) ? fs.readFileSync(p.검수표, "utf8") : "";
  const fresh = items.filter((i) => !old.includes(i));
  if (fresh.length || head) fs.appendFileSync(p.검수표, head + fresh.join("\n") + (fresh.length ? "\n" : ""), "utf8");
  return fresh.length;
}

const TEXT_EXT = [".txt", ".md", ".docx", ".hwpx", ".json", ".html", ".tsv"];
const TABLE_EXT = [".xlsx", ".csv"];
const readBody = (fp) => {
  const ext = path.extname(fp).toLowerCase();
  if ([".docx", ".hwpx"].includes(ext)) return readDocText(fp);
  return fs.readFileSync(fp, "utf8").replace(/^﻿/, "");
};

function mask(root) {
  const M = createMasker(root);
  const p = M.p;
  const files = fs.readdirSync(p.원본).filter((f) => !f.startsWith(".") && fs.statSync(path.join(p.원본, f)).isFile()).sort();
  const tables = {}, bodies = {};
  for (const f of files) {
    const fp = path.join(p.원본, f), ext = path.extname(f).toLowerCase();
    try {
      if (ext === ".xlsx") tables[f] = readXlsx(fp);
      else if (ext === ".csv") tables[f] = { 표: parseCsv(fs.readFileSync(fp, "utf8")) };
      else if (TEXT_EXT.includes(ext)) bodies[f] = readBody(fp);
    } catch (e) { M.review.push(`읽지 못한 파일 | ${f} | - | ${e.message}`); }
  }
  for (const sheets of Object.values(tables)) for (const rows of Object.values(sheets)) M.registerTable(rows);
  for (const [f, body] of Object.entries(bodies)) M.prescan(body, f);

  for (const f of fs.readdirSync(p.가명)) {
    const fp = path.join(p.가명, f);
    if (!f.startsWith(".") && fs.statSync(fp).isFile()) fs.rmSync(fp, { force: true });
  }
  let count = 0;
  for (const [f, sheets] of Object.entries(tables)) {
    const entries = Object.entries(sheets);
    for (const [title, rows] of entries) {
      if (!rows.length) continue;
      count += rows.length - 1;
      const stem = path.basename(f, path.extname(f));
      fs.writeFileSync(path.join(p.가명, entries.length === 1 ? `${stem}.csv` : `${stem}_${title}.csv`), toCsv(M.maskTable(rows, `${f} ${title}`)), "utf8");
    }
  }
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (f in bodies) {
      const lines = bodies[f].split(/\r?\n/);
      const out = [".docx", ".hwpx"].includes(ext) ? `${path.basename(f, ext)}.txt` : f;
      fs.writeFileSync(path.join(p.가명, out), lines.map((l, i) => M.maskText(l, `${f} ${i + 1}줄`)).join("\n"), "utf8");
      count += lines.length;
    } else if (!TABLE_EXT.includes(ext) && !TEXT_EXT.includes(ext)) {
      M.review.push(`처리 못 한 파일 | ${f} | - | ${howToConvert(ext)}. 가명자료로 옮기지 않았습니다`);
    }
  }
  M.save();
  const items = [...new Set(M.review)];
  fs.writeFileSync(p.검수표, "가명 처리 검수표\n담당자가 직접 확인합니다. 이 파일은 AI에게 보여 주지 않습니다.\n고칠 것이 있으면 명단.txt 를 고친 뒤 가명 처리를 다시 합니다.\n\n" + (items.length ? "종류 | 값 | 위치 | 할 일\n" + items.join("\n") : "확인할 항목이 없습니다.") + "\n", "utf8");
  return { files: files.length, rows: count, values: Object.keys(M.store.표).length, review: items.length };
}

function howToConvert(ext) {
  return ext === ".hwp" ? "한글에서 [다른 이름으로 저장]을 눌러 hwpx 형식으로 저장해 다시 넣기"
    : ext === ".pdf" ? "원래 문서(hwpx, docx, xlsx)를 넣거나 내용을 txt로 저장해 다시 넣기"
    : ext === ".xls" ? "엑셀에서 xlsx 형식으로 저장해 다시 넣기"
    : "xlsx, csv, docx, hwpx, txt 로 저장해 다시 넣기";
}

// 파일 하나를 가명본으로 만들어 가명자료/자동열람 에 둡니다. Claude가 아무 폴더의 파일을 열 때 씁니다.
const AUTO_DIR = "자동열람";
function maskFile(root, src) {
  const M = createMasker(root);
  const ext = path.extname(src).toLowerCase();
  const stem = path.basename(src, path.extname(src));
  const where = path.basename(src);
  const outDir = path.join(M.p.가명, AUTO_DIR);
  fs.mkdirSync(outDir, { recursive: true });
  let out, body;
  if (TABLE_EXT.includes(ext)) {
    const sheets = ext === ".xlsx" ? readXlsx(src) : { 표: parseCsv(fs.readFileSync(src, "utf8")) };
    for (const rows of Object.values(sheets)) M.registerTable(rows);
    const parts = Object.entries(sheets).filter(([, r]) => r.length).map(([t, r]) => [t, M.maskTable(r, `${where} ${t}`)]);
    if (parts.length === 1) { out = path.join(outDir, `${stem}.csv`); body = toCsv(parts[0][1]); }
    else { out = path.join(outDir, `${stem}.txt`); body = parts.map(([t, r]) => `## 시트: ${t}\n${toCsv(r).replace(/^﻿/, "")}`).join("\n"); }
  } else if (TEXT_EXT.includes(ext)) {
    const text = readBody(src);
    M.prescan(text, where);
    out = path.join(outDir, [".docx", ".hwpx"].includes(ext) ? `${stem}.txt` : path.basename(src));
    body = text.split(/\r?\n/).map((l, i) => M.maskText(l, `${where} ${i + 1}줄`)).join("\n");
  } else {
    throw new Error(`${where}: 가명 처리를 할 수 없는 형식입니다. ${howToConvert(ext)}.`);
  }
  fs.writeFileSync(out, body, "utf8");
  M.save();
  appendReview(M.p, M.review, "자동열람");
  return { out, review: M.review.length };
}

// 문장 하나를 가명으로 바꿉니다 (대화창 안내용). 새로 나온 값은 대응표에 넣어 되돌릴 수 있게 합니다.
function maskString(root, text, source = "대화창") {
  const M = createMasker(root);
  M.prescan(text, source);
  const out = M.maskText(text, source);
  if (out !== text) M.save();
  appendReview(M.p, M.review, source);
  return out;
}

function restore(root) {
  const p = paths(root);
  const store = loadStore(p);
  fs.mkdirSync(p.복원, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(p.결과)) {
    if (![".csv", ".txt", ".md", ".html"].includes(path.extname(f).toLowerCase())) continue;
    const text = restoreText(fs.readFileSync(path.join(p.결과, f), "utf8"), store);
    fs.writeFileSync(path.join(p.복원, f), text, "utf8");
    if ([".txt", ".md"].includes(path.extname(f).toLowerCase())) writeDocx(path.join(p.복원, path.basename(f, path.extname(f)) + ".docx"), text);
    n++;
  }
  return n;
}


function status(root) {
  const p = paths(root);
  const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith(".")) : []);
  const store = fs.existsSync(p.대응표) ? loadStore(p) : { 표: {} };
  const gi = path.join(root, ".gitignore");
  const ignored = fs.existsSync(gi) && fs.readFileSync(gi, "utf8").includes("개인정보_금고/");
  return { ready: fs.existsSync(p.금고), 원본: ls(p.원본).length, 가명: ls(p.가명).length, 결과: ls(p.결과).length, 복원: ls(p.복원).length, 대응값: Object.keys(store.표).length, ignored };
}

// 작업을 마치면 원본, 대응표, 검수표, 가명자료, AI결과를 지웁니다. 복원결과는 담당자가 고릅니다.
function finish(root, keepRestored) {
  const p = paths(root);
  let n = 0;
  const shred = (fp) => { try { const st = fs.statSync(fp); if (st.isFile()) fs.writeFileSync(fp, Buffer.alloc(st.size)); } catch {} fs.rmSync(fp, { recursive: true, force: true }); n++; };
  const wipe = (d) => { if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (f !== ".pii-vault") shred(path.join(d, f)); };
  wipe(p.원본); wipe(p.가명); wipe(p.결과);
  for (const f of [p.대응표, p.검수표]) if (fs.existsSync(f)) shred(f);
  if (!keepRestored) wipe(p.복원);
  return n;
}

module.exports = { createMasker, maskFile, maskString, appendReview, AUTO_DIR, TEXT_EXT, TABLE_EXT, status, finish, readDocText, writeDocx, zip, DIRS, paths, init, mask, restore, loadStore, restoreText, parseCsv, toCsv, readXlsx };
