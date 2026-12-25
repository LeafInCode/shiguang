#!/usr/bin/env bash
set -euo pipefail

# 拾光档案 · GitHub 拉取并安全更新本机服务（保留 .env 与 SHIGUANG_DATA_DIR）
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

if [ ! -d ".git" ]; then
  echo "当前目录还不是 Git 仓库，请先用 git clone 拉取你的 GitHub 仓库后再使用本脚本。"
  exit 1
fi

echo "[1/4] 拉取 GitHub 最新代码..."
git pull --ff-only

echo "[2/4] 同步依赖..."
npm install --legacy-peer-deps

echo "[3/4] 重新构建前端页面..."
npm run build

echo "[4/4] 重启服务..."
if command -v supervisorctl >/dev/null 2>&1 && supervisorctl status shiguang >/dev/null 2>&1; then
  supervisorctl restart shiguang
  supervisorctl status shiguang
else
  echo "未检测到 supervisor 中的 shiguang 进程，请手动重启服务（例如 bash deploy/start-xiaomi.sh）。"
fi

echo "更新完成！你的 .env 口令配置与数据目录均保持原样未改动。"
