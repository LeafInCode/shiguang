#!/usr/bin/env bash
set -euo pipefail

# 拾光档案 · 小米 10 Pro（Termux + PRoot Ubuntu）一键启动脚本
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

export NODE_ENV=production
export PORT="${PORT:-3000}"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

export SHIGUANG_DATA_DIR="${SHIGUANG_DATA_DIR:-$HOME/shiguang-data}"
mkdir -p "$SHIGUANG_DATA_DIR/media"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node.js 22.5+（Termux/Ubuntu 可用 nvm 或 nodesource 安装）。"
  exit 1
fi

if ! node -e "require('node:sqlite')" >/dev/null 2>&1; then
  echo "当前 Node.js 版本（$(node -v)）不支持内置 node:sqlite，请升级到 Node.js 22.5+。"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "首次启动：正在安装依赖..."
  npm install --legacy-peer-deps
fi

if [ ! -d "dist" ]; then
  echo "首次启动：正在构建前端静态资源..."
  npm run build
fi

echo "========================================"
echo "  拾光档案 · 本地家庭服务"
echo "  数据目录：$SHIGUANG_DATA_DIR"
echo "  监听端口：$PORT"
if command -v hostname >/dev/null 2>&1; then
  echo "  局域网地址：http://$(hostname -I 2>/dev/null | awk '{print $1}'):$PORT"
fi
if command -v tailscale >/dev/null 2>&1; then
  TS_IP="$(tailscale ip -4 2>/dev/null | head -n 1 || true)"
  if [ -n "$TS_IP" ]; then
    echo "  Tailscale 地址：http://$TS_IP:$PORT"
  fi
fi
echo "========================================"

RUN_CMD=()
if node -e "import('./server/db.ts')" >/dev/null 2>&1; then
  RUN_CMD=(node server.ts)
elif node --experimental-strip-types -e "import('./server/db.ts')" >/dev/null 2>&1; then
  RUN_CMD=(node --experimental-strip-types server.ts)
elif [ -x "./node_modules/.bin/tsx" ]; then
  RUN_CMD=(./node_modules/.bin/tsx server.ts)
else
  echo "当前 Node 版本无法直接运行 TypeScript，请升级到 Node 22.18+ 或安装完整依赖。"
  exit 1
fi

STOP_REQUESTED=0
CHILD_PID=""

cleanup() {
  STOP_REQUESTED=1
  if [ -n "$CHILD_PID" ] && kill -0 "$CHILD_PID" >/dev/null 2>&1; then
    kill "$CHILD_PID" >/dev/null 2>&1 || true
    wait "$CHILD_PID" 2>/dev/null || true
  fi
  echo "[shiguang] 收到停止信号，服务已安全退出。"
  exit 0
}

trap cleanup INT TERM

BACKOFF=3
while [ "$STOP_REQUESTED" -eq 0 ]; do
  START_TS="$(date +%s)"
  set +e
  "${RUN_CMD[@]}" &
  CHILD_PID=$!
  wait "$CHILD_PID"
  EXIT_CODE=$?
  set -e
  CHILD_PID=""

  if [ "$STOP_REQUESTED" -eq 1 ] || [ "$EXIT_CODE" -eq 0 ]; then
    break
  fi

  UPTIME=$(( $(date +%s) - START_TS ))
  if [ "$UPTIME" -ge 30 ]; then
    BACKOFF=3
  fi

  echo "[shiguang] 服务异常退出（退出码 $EXIT_CODE），${BACKOFF} 秒后自动拉起..."
  sleep "$BACKOFF"
  BACKOFF=$(( BACKOFF * 2 ))
  if [ "$BACKOFF" -gt 30 ]; then
    BACKOFF=30
  fi
done
