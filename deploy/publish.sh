#!/usr/bin/env bash
# ASHEN REALM 배포 빌드/푸시 스크립트
#   1) apps/web 를 GitHub Pages 하위 경로(/ashen-realm/)로 빌드
#   2) publish_repo/ 에 소스 + docs/ 빌드 산출물 동기화 (docs/config.js = 백엔드 API 주소)
#   3) main 브랜치 커밋 + push (origin 이 있으면)
#
# 사용법: bash deploy/publish.sh ["커밋 메시지"]
#   백엔드 주소 변경: publish_repo/docs/config.js 수정 후 다시 실행
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUB="${PUBLISH_REPO:-$ROOT/publish_repo}"
export PATH="/workspace/tools/node/bin:$PATH"
MSG="${1:-ASHEN REALM — GitHub Pages + 무료 API 배포}"

echo "== 1/4 웹 빌드 (base=/ashen-realm/)"
(cd "$ROOT/apps/web" && VITE_BASE=/ashen-realm/ npm run build)

echo "== 2/4 소스 동기화 → $PUB"
mkdir -p "$PUB/docs" "$PUB/deploy"

rm -rf "$PUB/apps/web" && mkdir -p "$PUB/apps/web"
cp -a "$ROOT/apps/web/." "$PUB/apps/web/"
rm -rf "$PUB/apps/web/node_modules" "$PUB/apps/web/dist"

rm -rf "$PUB/apps/server" && mkdir -p "$PUB/apps/server"
cp -a "$ROOT/apps/server/." "$PUB/apps/server/"
rm -rf "$PUB/apps/server/node_modules" "$PUB/apps/server/dist"

rm -rf "$PUB/packages/core" && mkdir -p "$PUB/packages/core"
cp -a "$ROOT/packages/core/." "$PUB/packages/core/"
rm -rf "$PUB/packages/core/node_modules"

cp "$ROOT/deploy/Dockerfile" "$ROOT/deploy/publish.sh" "$PUB/deploy/"
rm -rf "$PUB/deploy/migrations" && cp -a "$ROOT/deploy/migrations" "$PUB/deploy/migrations"
cp "$ROOT/README.md" "$ROOT/render.yaml" "$ROOT/.dockerignore" "$PUB/"

echo "== 3/4 docs/ ← dist/ (config.js 보존)"
CONFIG_BACKUP=""
if [ -f "$PUB/docs/config.js" ]; then CONFIG_BACKUP="$(cat "$PUB/docs/config.js")"; fi
rm -rf "$PUB/docs" && mkdir -p "$PUB/docs"
cp -a "$ROOT/apps/web/dist/." "$PUB/docs/"
if [ -n "$CONFIG_BACKUP" ]; then printf '%s\n' "$CONFIG_BACKUP" > "$PUB/docs/config.js"; fi
if [ ! -f "$PUB/docs/config.js" ]; then printf "window.__ASHEN_API_BASE__ = '';\n" > "$PUB/docs/config.js"; fi
touch "$PUB/docs/.nojekyll"

cd "$PUB"
if [ ! -d .git ]; then
  git init -b main
fi
if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin https://github.com/ksj118/ashen-realm.git
fi
printf 'node_modules/\napps/*/node_modules/\npackages/*/node_modules/\n.DS_Store\n' > .gitignore

echo "== 4/4 커밋 + push"
git add -A
if ! git diff --cached --quiet; then
  git -c user.name=ksj118 -c user.email=ksj118@users.noreply.github.com commit -m "$MSG"
else
  echo "변경 없음"
fi
if git ls-remote --exit-code origin >/dev/null 2>&1; then
  git push -u origin main
else
  echo "(원격 저장소가 아직 없음 — 저장소 생성 후 'cd $PUB && git push -u origin main')"
fi
