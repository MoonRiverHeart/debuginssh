#!/usr/bin/env bash
# Double-click helper for Linux/macOS: starts the local companion and opens
# the web app. It only listens on 127.0.0.1.
set -e
cd "$(dirname "$0")/.."

if ! command -v node >/dev/null 2>&1; then
  echo "需要先安装 Node.js 18 或更新版本：https://nodejs.org/"
  read -r -p "按回车键退出…" _
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "第一次运行，正在安装依赖…"
  npm install
fi

if [ ! -f dist/index.html ]; then
  echo "正在构建网页…"
  npm run build
fi

exec node bridge/server.mjs
