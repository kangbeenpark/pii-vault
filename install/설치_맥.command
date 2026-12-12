#!/bin/bash
# 개인정보 금고 설치 (맥). 더블클릭으로 실행합니다.
# 하는 일: 프로그램을 ~/.4242lab/pii-vault 에 복사 → Claude Code에 플러그인 등록 → 문서 폴더에 금고 폴더 만들기 → 바탕화면에 바로가기 만들기
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
APP="$HOME/.4242lab/pii-vault"
VAULT="$HOME/Documents/개인정보금고"

say() { printf '\n%s\n' "$1"; }
fail() { say "설치를 멈췄습니다: $1"; say "이 창을 닫으려면 아무 키나 누르세요."; read -r -n 1; exit 1; }

say "개인정보 금고를 설치합니다."

# 1. Node, Claude Code 확인 (Claude Code 설치 방식에 따라 경로가 다릅니다)
export PATH="$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null 2>&1 || { open "https://nodejs.org/ko/download"; fail "Node.js가 없습니다. 열린 누리집에서 LTS 버전을 설치한 뒤 다시 실행하세요."; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || fail "Node.js 18 이상이 필요합니다. 지금은 $(node -v) 입니다."
command -v claude >/dev/null 2>&1 || fail "Claude Code가 없습니다. https://claude.com/claude-code 에서 Claude Code를 먼저 설치하세요."

# 2. 프로그램 복사 (압축을 푼 폴더를 지워도 계속 쓸 수 있게)
[ -f "$HERE/plugin/.claude-plugin/plugin.json" ] || fail "plugin 폴더를 찾지 못했습니다. 압축을 푼 폴더 안에서 실행하세요."
mkdir -p "$APP" && rm -rf "$APP/plugin" && cp -R "$HERE/plugin" "$APP/plugin" || fail "프로그램을 복사하지 못했습니다."
say "1/4 프로그램을 복사했습니다: $APP"

# 3. Claude Code에 등록 (이미 있으면 새 버전으로 바꿉니다)
if claude plugin marketplace list 2>/dev/null | grep -q "4242lab"; then
  claude plugin marketplace update 4242lab >/dev/null 2>&1
else
  claude plugin marketplace add "$APP/plugin" >/dev/null 2>&1 || fail "Claude Code에 등록하지 못했습니다."
fi
if claude plugin list 2>/dev/null | grep -q "pii-vault@4242lab"; then
  claude plugin update pii-vault@4242lab >/dev/null 2>&1
else
  claude plugin install pii-vault@4242lab >/dev/null 2>&1 || fail "플러그인을 설치하지 못했습니다."
fi
claude plugin list 2>/dev/null | grep -q "pii-vault@4242lab" || fail "설치를 확인하지 못했습니다."
say "2/4 Claude Code에 개인정보 금고를 등록했습니다."

# 4. 금고 폴더 만들기
mkdir -p "$VAULT"
node -e 'require(process.argv[1]).init(process.argv[2])' "$APP/plugin/server/engine.js" "$VAULT" || fail "금고 폴더를 만들지 못했습니다."
say "3/4 금고 폴더를 만들었습니다: $VAULT"

# 5. 바탕화면 바로가기: 금고 폴더에서 Claude Code 열기
LINK="$HOME/Desktop/개인정보 금고 열기.command"
cat > "$LINK" <<EOF
#!/bin/bash
export PATH="\$HOME/.local/bin:\$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:\$PATH"
# 중계 프로그램을 켜고 Claude Code를 엽니다. 서버에는 가명만 가고, 화면에는 원래 값이 보입니다.
open "$VAULT/개인정보_원본"
node "$APP/plugin/proxy/start.js" "$VAULT" "/pii-vault:금고-시작"
EOF
chmod +x "$LINK"
say "4/4 바탕화면에 '개인정보 금고 열기' 바로가기를 만들었습니다."

say "설치를 마쳤습니다.
- 바탕화면의 '개인정보 금고 열기'를 더블클릭하면 금고 폴더에서 Claude Code가 열립니다.
  이렇게 열면 서버에는 가명만 가고, 화면에는 원래 이름이 보입니다.
- 실제 자료는 열린 개인정보_원본 폴더에 넣습니다.
- 개인 요금제(Pro, Max)라면 claude.ai 설정 > 개인정보 보호에서 'Claude 개선에 도움' 항목을 끄세요."
say "이 창을 닫으려면 아무 키나 누르세요."
read -r -n 1
