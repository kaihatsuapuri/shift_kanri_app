#!/bin/sh
# データベースのバックアップ（毎日 cron で実行する想定）
# 例: sudo crontab -e で「15 3 * * * /opt/shift_kanri_app/deploy/backup.sh」
set -eu
SRC=/opt/shift_kanri_app/data/shift.db
DEST=/opt/shift_kanri_app/backup
mkdir -p "$DEST"
# 動いている最中でも安全にコピーできる sqlite の機能を使う
node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[1]);
db.exec(\"VACUUM INTO '\" + process.argv[2] + \"'\");
" "$SRC" "$DEST/shift-$(date +%Y%m%d).db" 2>/dev/null
# 30日より古いバックアップは削除
find "$DEST" -name 'shift-*.db' -mtime +30 -delete
