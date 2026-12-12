#!/bin/sh
# 데스크톱 확장(.mcpb) 만들기. plugin/server 를 복사해 묶습니다.
set -e
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/server && cp manifest.json build/ && cp ../plugin/server/*.js build/server/
npx -y @anthropic-ai/mcpb pack build ../dist/개인정보금고.mcpb
