#!/usr/bin/env bash
set -euo pipefail

# 在目标设备（如小米 10 Pro）上本地生成独立随机口令与持久化数据目录配置（.env）
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

DATA_DIR="${1:-$HOME/shiguang-data}"

if [ -f ".env" ]; then
  echo "检测到已存在 .env，为防止覆盖现有口令已中止。如需重置请先备份或删除 .env。"
  exit 1
fi

if command -v node >/dev/null 2>&1; then
  PASSCODE="$(node -e "const c=require('crypto'); process.stdout.write(c.randomBytes(9).toString('base64url'))")"
elif command -v openssl >/dev/null 2>&1; then
  PASSCODE="$(openssl rand -base64 12 | tr -d '/+=' | head -c 12)"
else
  echo "需要 node 或 openssl 来生成随机口令。"
  exit 1
fi

mkdir -p "$DATA_DIR/media"

cat > .env <<EOF
PORT=3000
SHIGUANG_PASSCODE="$PASSCODE"
SHIGUANG_DATA_DIR="$DATA_DIR"
EOF

chmod 600 .env

echo "========================================"
echo "  已生成本机配置文件：.env（权限 600）"
echo "  SHIGUANG_DATA_DIR=$DATA_DIR"
echo "  SHIGUANG_PASSCODE=$PASSCODE"
echo "  请妥善记下上方口令，家人首次打开网页解锁后即可持续同步。"
echo "========================================"
