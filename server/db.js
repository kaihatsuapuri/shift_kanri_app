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
      note       TEXT,
      UNIQUE (staff_id, date)
    );

    -- シフト表の「備考」欄（スタッフ×週）
    CREATE TABLE IF NOT EXISTS week_notes (
      staff_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      note       TEXT NOT NULL,
      PRIMARY KEY (staff_id, week_start)
    );
  `)
  return db
}
