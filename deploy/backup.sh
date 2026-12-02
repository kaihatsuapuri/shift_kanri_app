#!/bin/sh
# データベースのバックアップ（毎日 cron で実行する想定）
# 例: sudo crontab -e で「15 3 * * * /opt/shift_kanri_app/deploy/backup.sh」
# data/backup/shift-YYYYMMDD.db を作り、30日より古いものは消します。
set -eu
cd "$(dirname "$0")/.."
DB_FILE="${DB_FILE:-/opt/shift_kanri_app/data/shift.db}" node --disable-warning=ExperimentalWarning scripts/backup.cjs
