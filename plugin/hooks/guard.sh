#!/bin/sh
# 금고 지킴이 실행. Node가 없으면 금고 있는 폴더에서는 작업을 멈춥니다.
if ! command -v node >/dev/null 2>&1; then
  if [ -d "$CLAUDE_PROJECT_DIR/개인정보_금고" ]; then echo "Node가 없어 금고 지킴이가 작동하지 않습니다. 작업을 멈춥니다." >&2; exit 2; fi
  exit 0
fi
node "$(dirname "$0")/guard.js"
[ $? -eq 0 ] || exit 2
