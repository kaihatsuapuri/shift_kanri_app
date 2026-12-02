#!/bin/sh
# Docker の起動スクリプト
# ./data を root の持ち物として Docker が作った場合でも書き込めるよう、持ち主を直してから
# 一般ユーザー（node）に切り替えてアプリを動かす（アプリ自体は root では動かさない）
set -e
DATA_DIR="$(dirname "${DB_FILE:-/app/data/shift.db}")"
mkdir -p "$DATA_DIR"
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
