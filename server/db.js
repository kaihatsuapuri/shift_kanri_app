import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      login_id      TEXT NOT NULL UNIQUE,
      name          TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('manager', 'staff')),
      -- part: アルバイト / employee: 社員（シフト表の下段に表示）
      kind          TEXT NOT NULL DEFAULT 'part' CHECK (kind IN ('part', 'employee')),
      sort_order    INTEGER NOT NULL DEFAULT 0,
      color         TEXT NOT NULL DEFAULT '#4f8cff',
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    -- 1人1日に複数（例：朝と夕方）入れる
    CREATE TABLE IF NOT EXISTS shifts (
      id         TEXT PRIMARY KEY,
      staff_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date       TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time   TEXT NOT NULL,
      duties     TEXT NOT NULL DEFAULT ''  -- 担当（カンマ区切り）
    );
    CREATE INDEX IF NOT EXISTS idx_shifts_date ON shifts(date);

    CREATE TABLE IF NOT EXISTS requests (
      id         TEXT PRIMARY KEY,
      staff_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date       TEXT NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('available', 'unavailable')),
      start_time TEXT,
      end_time   TEXT,
      -- 午前＋午後など、1日2回入りたいときの2回目
      start_time2 TEXT,
      end_time2   TEXT,
      note       TEXT,
      UNIQUE (staff_id, date)
    );

    -- ポジションごとのスキル（1〜10、店長だけが見る・付ける）
    CREATE TABLE IF NOT EXISTS staff_skills (
      staff_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      position TEXT NOT NULL,
      level    INTEGER NOT NULL CHECK (level BETWEEN 1 AND 10),
      PRIMARY KEY (staff_id, position)
    );

    -- シフト表のマスの斜線（休み）。スタッフ×日付
    CREATE TABLE IF NOT EXISTS cell_marks (
      staff_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date     TEXT NOT NULL,
      PRIMARY KEY (staff_id, date)
    );

    -- 店長の設定（AIシフト提案の必要人数など）
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- 店長が確定した週（確定後は店長以外は変更できない）
    CREATE TABLE IF NOT EXISTS week_locks (
      week_start TEXT PRIMARY KEY,  -- その週の月曜 YYYY-MM-DD
      locked_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      locked_by  TEXT
    );

    -- シフト表の「備考」欄（スタッフ×週）
    CREATE TABLE IF NOT EXISTS week_notes (
      staff_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      note       TEXT NOT NULL,
      PRIMARY KEY (staff_id, week_start)
    );
  `)
  // 古いDBに列がなければ追加
  const cols = db.prepare('PRAGMA table_info(requests)').all().map((c) => c.name)
  if (!cols.includes('start_time2')) {
    db.exec('ALTER TABLE requests ADD COLUMN start_time2 TEXT; ALTER TABLE requests ADD COLUMN end_time2 TEXT;')
  }
  const shiftCols = db.prepare('PRAGMA table_info(shifts)').all().map((c) => c.name)
  if (!shiftCols.includes('position')) {
    // そのシフトで入るポジション（キッチン等）。空なら未指定
    db.exec("ALTER TABLE shifts ADD COLUMN position TEXT NOT NULL DEFAULT ''")
  }
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'status')) {
    // active: 使える / pending: 本人が登録して店長の承認待ち
    db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")
  }
  if (!db.prepare('PRAGMA table_info(shifts)').all().some((c) => c.name === 'reason')) {
    // AIが提案したときの配置理由（改行区切り）。手で時間を変えたら消す
    db.exec("ALTER TABLE shifts ADD COLUMN reason TEXT NOT NULL DEFAULT ''")
  }
  return db
}
