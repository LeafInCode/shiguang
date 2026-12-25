#!/usr/bin/env bash
set -euo pipefail

# 拾光档案 · 3-2-1 本地备份脚本（SQLite + 磁盘照片目录）
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

DATA_DIR="${SHIGUANG_DATA_DIR:-$HOME/shiguang-data}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/shiguang-backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_DIR/shiguang-$STAMP.tar.gz"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DATA_DIR/shiguang.sqlite" ]; then
  echo "未找到数据库文件：$DATA_DIR/shiguang.sqlite"
  exit 1
fi

# 若安装了 sqlite3，优先生成一致性快照；否则直接归档当前数据目录
TMP_DB=""
if command -v sqlite3 >/dev/null 2>&1; then
  TMP_DB="$(mktemp)"
  sqlite3 "$DATA_DIR/shiguang.sqlite" ".backup '$TMP_DB'"
  cp "$TMP_DB" "$BACKUP_DIR/shiguang-db-$STAMP.sqlite"
  rm -f "$TMP_DB"
fi

tar -czf "$TARGET" -C "$DATA_DIR" .

# 仅保留最近 14 份备份，避免占满手机存储
ls -1t "$BACKUP_DIR"/shiguang-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "$BACKUP_DIR"/shiguang-db-*.sqlite 2>/dev/null | tail -n +15 | xargs -r rm -f

echo "备份完成：$TARGET"
echo "建议将 $BACKUP_DIR 同步到另一块硬盘或加密云盘（3-2-1 策略）。"
