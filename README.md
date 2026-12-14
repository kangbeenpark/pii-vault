# pii-vault (개인정보 금고)

A local privacy layer for small social service organizations that want to use AI on case records without sending client names and numbers to a cloud model.

pii-vault replaces personal information in files and chat with tokens such as `[인물001]` before anything reaches the model. The token table stays on the organization's own computer, and the model's answer is restored to the original values there.

Demo (48 s, fabricated data): [demo/pii-vault-demo.mp4](demo/pii-vault-demo.mp4)

Status: v0.3.0, working prototype. Tested on macOS with fabricated data only. Windows has not been tested yet.

## What it does

- Runs as a Claude Code plugin and MCP server, written in plain Node.js (18 or later) with no npm dependencies.
- Replaces names, phone numbers, Korean resident registration numbers, account numbers, emails and detailed addresses with tokens before data reaches the model.
- Keeps the token-to-value table in a local folder (`개인정보_금고`). Model output is restored on the user's computer, including Word (docx) export.
- Reads xlsx, csv, docx, hwpx and txt. hwp and pdf files are listed in a review file for manual conversion.
- A PreToolUse hook blocks reads of the original, vault and restored folders, including NFD paths, wildcards and script-based listing.
- An optional local proxy, set through `ANTHROPIC_BASE_URL`, masks every outgoing request and restores incoming text and tool inputs.

## Limits

- Detection is rule-based. It can miss names or identifiers written in unusual ways. Staff should still review what they send.
- This is pseudonymization, not anonymization. Context in a case record can still identify a person.
- The proxy cannot mask images or document attachments, so it removes them from outgoing requests.

## Install

Requires Claude Code and Node.js LTS.

```
/plugin marketplace add kangbeenpark/pii-vault
/plugin install pii-vault@4242lab
```

Then run `/pii-vault:금고-시작` in a working folder. The macOS and Windows install scripts in `install/` set up the vault folder and a desktop shortcut that starts the proxy.

## Test

```
node test/run.js   # 70 cases, fabricated data in samples/
node test/eval.js  # detection rate on 16 hard cases (missed values, wrongly removed values)
sh build.sh        # tests, then dist/개인정보금고_v<version>.zip
```

`test/eval.js` measures how much the engine catches rather than pass/fail. Current result: 11 of 12 values masked (92%), 8 of 8 non-personal values kept (100%). Known gap: a name written without an honorific or particle cue (e.g. "어제 김서연과 통화") is not detected.

All names, numbers and records in `samples/` and `test/` are fabricated.

## Layout

| Path | Contents |
|---|---|
| `plugin/server/` | Masking engine and MCP server |
| `plugin/hooks/` | Guard hook (blocks reads of originals, masks chat input) |
| `plugin/proxy/` | Optional local proxy |
| `plugin/commands/`, `plugin/skills/` | Slash commands and skill |
| `install/` | macOS and Windows install scripts, user guide (Korean) |
| `desktop/` | Claude Desktop extension manifest (.mcpb) |
| `samples/` | Fabricated case records for testing |

## 한국어 안내

개인정보 금고는 상담기록, 신청서, 메일 속 이름, 연락처, 주민등록번호를 가명으로 바꿔 AI에 보내고, 답은 기관 컴퓨터에서 원래 값으로 되돌립니다. 대응표는 기관 컴퓨터에만 남습니다. 사용 방법은 `install/사용안내.txt`에 있습니다.

## License

MPL-2.0. Made by 4242Lab.
