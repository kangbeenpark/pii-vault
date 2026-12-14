#!/usr/bin/env node
// 가명 처리 평가. 통과, 실패 시험(run.js)과 달리 "얼마나 잡고, 얼마나 잘못 지우나"를 잰다.
// 놓치기 쉬운 형식을 일부러 넣었다. 모두 가상 자료.  실행: node test/eval.js
// 결과는 test/eval-history.tsv 에 한 줄씩 쌓는다. 2026-12-14 추가
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const E = require("../plugin/server/engine.js");

// hide: 가명자료에 남으면 안 되는 값, keep: 지워지면 안 되는 값(오탐 확인)
const CASES = [
  { id: "주민번호 2020년 10월 이후 발급(끝자리 무작위)", text: "주민번호 210315-3987651 확인", hide: ["210315-3987651"] },
  { id: "휴대폰 하이픈 없음", text: "보호자 01023456789 연락", hide: ["01023456789"] },
  { id: "휴대폰 띄어쓰기", text: "연락처 010 2345 6789", hide: ["010 2345 6789"] },
  { id: "휴대폰 국가번호", text: "해외 체류 중 +82 10-2345-6789", hide: ["10-2345-6789"] },
  { id: "호칭 앞 이름", text: "이도윤 선생님과 면담", hide: ["이도윤"] },
  { id: "두 글자 이름", text: "김결 씨가 전화함", hide: ["김결"] },
  { id: "호칭 없는 이름", text: "어제 김서연과 통화했다", hide: ["김서연"] },
  { id: "조사 붙은 이름", text: "박하준이 쉼터에 입소", hide: ["박하준"] },
  { id: "생년월일", text: "2008년 3월 5일생, 고등학교 2학년", hide: ["2008년 3월 5일"] },
  // 학교, 기관 이름은 본문에서 바로 지우지 않고 검수표로 담당자에게 넘기는 설계(엔진 REVIEW_WORDS)
  { id: "학교 이름은 검수표 안내", text: "서울신림초등학교 5학년 재학", hide: [], review: ["서울신림초등학교"] },
  { id: "생년월일 칸 뒤 날짜", text: "생년월일: 2009.11.02", hide: ["2009.11.02"] },
  { id: "오탐: 사업 기간 날짜", text: "사업 기간 2027년 1월 5일부터 6월 30일까지", hide: [], keep: ["2027년 1월 5일"] },
  { id: "차량번호", text: "차량 12가 3456 으로 이동", hide: ["12가 3456"] },
  { id: "상세주소", text: "인천 남동구 구월로 123, 5층", hide: ["구월로 123"], keep: ["인천 남동구"] },
  { id: "오탐: 법 조항, 기관, 통계", text: "아동복지법 제38조, 보건복지부 2025년 자료 기준 20명", hide: [],
    keep: ["아동복지법 제38조", "보건복지부", "2025년", "20명"] },
  { id: "오탐: 흔한 낱말", text: "담당 선생님과 신규 학생이 함께 참석", hide: [], keep: ["담당 선생님", "신규 학생"] },
];

const rows = [];
let hidden = 0, hideTotal = 0, kept = 0, keepTotal = 0;
for (const c of CASES) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "금고평가-"));
  E.init(root);
  const out = E.maskString(root, c.text, "평가");
  const missed = c.hide.filter((v) => out.includes(v));
  const reviewText = fs.existsSync(E.paths(root).검수표) ? fs.readFileSync(E.paths(root).검수표, "utf8") : "";
  const lost = (c.keep || []).filter((v) => !out.includes(v))
    .concat((c.review || []).filter((v) => !reviewText.includes(v)).map((v) => `검수표에 없음: ${v}`));
  hidden += c.hide.length - missed.length; hideTotal += c.hide.length;
  kept += (c.keep || []).length - lost.length; keepTotal += (c.keep || []).length;
  rows.push({ id: c.id, ok: !missed.length && !lost.length, missed, lost });
  fs.rmSync(root, { recursive: true, force: true });
}

for (const r of rows) {
  const note = [r.missed.length ? `놓침 ${r.missed.length}` : "", r.lost.length ? `잘못 지움 ${r.lost.length}` : ""].filter(Boolean).join(", ");
  console.log(`${r.ok ? "○" : "×"} ${r.id}${note ? `  (${note})` : ""}`);
}
const recall = hideTotal ? hidden / hideTotal : 1;
const keepRate = keepTotal ? kept / keepTotal : 1;
console.log(`\n가려야 할 값 ${hidden}/${hideTotal} (${(recall * 100).toFixed(0)}%), 남겨야 할 값 ${kept}/${keepTotal} (${(keepRate * 100).toFixed(0)}%)`);
const line = [new Date().toISOString().slice(0, 16).replace("T", " "), `${hidden}/${hideTotal}`, `${kept}/${keepTotal}`,
  rows.filter((r) => !r.ok).map((r) => r.id).join("; ")].join("\t");
fs.appendFileSync(path.join(__dirname, "eval-history.tsv"), line + "\n");
