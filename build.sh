#!/bin/sh
# 배포 묶음 만들기: 시험 → dist/개인정보금고_v버전.zip (+ 데스크톱 확장 .mcpb)
set -e
cd "$(dirname "$0")"
VER=$(node -p 'require("./plugin/.claude-plugin/plugin.json").version')
node test/run.js
OUT="dist/개인정보금고_v$VER"
rm -rf "$OUT" "$OUT.zip" && mkdir -p "$OUT/가상_실습자료"
cp -R plugin "$OUT/plugin"
cp install/설치_맥.command install/설치_윈도우.bat install/사용안내.txt "$OUT/"
cp samples/* "$OUT/가상_실습자료/"
chmod +x "$OUT/설치_맥.command" "$OUT/plugin/hooks/guard.sh"
# 윈도우 메모장에서도 보이게: 안내문은 BOM + CRLF, bat 은 CRLF
python3 -c "import sys;p=sys.argv[1];s=open(p,encoding='utf-8-sig').read().replace('\r\n','\n').replace('\n','\r\n');open(p,'w',encoding='utf-8-sig',newline='').write(s)" "$OUT/사용안내.txt"
find "$OUT" -name ".DS_Store" -delete
python3 install/pack.py "$OUT" "$OUT.zip"
rm -rf "$OUT"
echo "만들었습니다: dist/개인정보금고_v$VER.zip"
if [ "$1" = "--mcpb" ]; then sh desktop/build.sh; fi
