// シフト管理アプリのサーバー（Node.js 標準機能のみ・外部依存なし）
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DUTIES } from '../shared/duties.js'
import { POSITIONS, SKILL_MAX } from '../shared/positions.js'
import { normalizeSettings, proposeWeek } from '../shared/scheduler.js'
import { monthWorkbook, weekWorkbook } from './exports.js'
import { parseHistoryCsv } from '../shared/patterns.js'
import { openDb } from './db.js'
import {
  clearLoginFailures,
  createSession,
  deleteSession,
  getSessionUser,
  hashPassword,
  loginBlocked,
  recordLoginFailure,
  verifyPassword,
} from './auth.js'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const PORT = Number(process.env.PORT ?? 3000)
const HOST = process.env.HOST ?? '0.0.0.0'
const DB_FILE = process.env.DB_FILE ?? join(ROOT, 'data', 'shift.db')
const DIST = join(ROOT, 'dist')
const COOKIE = 'shift_session'
// HTTPS で公開する場合は SECURE_COOKIE=1 にする
const SECURE_COOKIE = process.env.SECURE_COOKIE === '1'
// サブパスで公開する場合（例 https://kinesis-jp.com/komeda）は BASE_PATH=/komeda にする
const BASE_PATH = (process.env.BASE_PATH ?? '').replace(/\/+$/, '')
if (BASE_PATH && !/^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(BASE_PATH)) {
  throw new Error('BASE_PATH は /komeda のように / から始めてください')
}
// Caddy / nginx などのリバースプロキシの後ろで動かす場合は TRUST_PROXY=1 にする
// （ログイン失敗の回数制限を、プロキシではなく本当の接続元ごとに数えるため）
const TRUST_PROXY = process.env.TRUST_PROXY === '1'

function clientIp(req) {
  if (TRUST_PROXY) {
    // プロキシが末尾に付け足した値（＝プロキシから見た接続元）を使う。先頭側は偽装できるので使わない
    const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((v) => v.trim()).filter(Boolean)
    if (xff.length) return xff[xff.length - 1]
  }
  return req.socket.remoteAddress ?? ''
}

const COLORS = ['#4f8cff', '#ff7a59', '#2bb673', '#b56cff', '#f5b700', '#ff5c8a', '#14b8c4']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
// 管理番号（ログインに使う）。数字だけでも英字入り（A001 など）でもよい
const LOGIN_ID_RE = /^[a-zA-Z0-9_.-]{1,20}$/
/** 全角英数字・全角ハイフンを半角にし、前後の空白を取る（０１２ → 012） */
const normalizeNumber = (v) =>
  typeof v === 'string'
    ? v
        .trim()
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[－ー―‐]/g, '-')
    : v

export function createApp(db) {
  // ---- helpers ----
  class HttpError extends Error {
    constructor(status, message) {
      super(message)
      this.status = status
    }
  }
  const bad = (msg) => new HttpError(400, msg)

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }

  function parseCookies(req) {
    const out = {}
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const i = part.indexOf('=')
      if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
    }
    return out
  }

  function sessionCookie(token, maxAge) {
    return `${COOKIE}=${token}; Path=${BASE_PATH || '/'}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE_COOKIE ? '; Secure' : ''}`
  }

  async function readJson(req) {
    // 簡易 CSRF 対策：JSON 以外の更新リクエストは受け付けない
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
      throw new HttpError(415, 'Content-Type は application/json にしてください')
    }
    let size = 0
    const chunks = []
    for await (const c of req) {
      size += c.length
      if (size > 100_000) throw new HttpError(413, 'リクエストが大きすぎます')
      chunks.push(c)
    }
    try {
      return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
    } catch {
      throw bad('JSON の形式が正しくありません')
    }
  }

  const str = (v, name, max = 100) => {
    if (typeof v !== 'string' || !v.trim()) throw bad(`${name} を入力してください`)
    if (v.length > max) throw bad(`${name} が長すぎます`)
    return v.trim()
  }
  const date = (v) => {
    if (typeof v !== 'string' || !DATE_RE.test(v)) throw bad('日付の形式が正しくありません')
    return v
  }
  const time = (v) => {
    if (typeof v !== 'string' || !TIME_RE.test(v)) throw bad('時刻の形式が正しくありません')
    return v
  }
  const password = (v) => {
    if (typeof v !== 'string' || v.length < 8) throw bad('パスワードは8文字以上にしてください')
    if (v.length > 200) throw bad('パスワードが長すぎます')
    return v
  }
  const loginId = (raw) => {
    const v = normalizeNumber(raw)
    if (typeof v !== 'string' || !LOGIN_ID_RE.test(v)) {
      throw bad('管理番号は数字か英数字（20文字まで、- も可）にしてください')
    }
    return v
  }

  const hasUsers = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0

  const staffRows = () =>
    db
      .prepare(
        `SELECT id, login_id AS loginId, name, color, kind FROM users
          WHERE role = 'staff' AND status = 'active' ORDER BY sort_order, created_at`,
      )
      .all()
      .map((r) => ({ ...r }))

  // 本人が登録して、店長の承認を待っている人
  const pendingRows = () =>
    db
      .prepare(
        `SELECT id, login_id AS loginId, name, created_at AS createdAt FROM users
          WHERE role = 'staff' AND status = 'pending' ORDER BY created_at`,
      )
      .all()
      .map((r) => ({ ...r }))

  /** 次の管理番号（数字の管理番号の最大＋1。桁数はそろえる。まだなければ 0001） */
  const nextLoginId = () => {
    const nums = db
      .prepare('SELECT login_id FROM users')
      .all()
      .map((r) => r.login_id)
      .filter((v) => /^\d+$/.test(v))
    if (!nums.length) return '0001'
    const width = Math.max(4, ...nums.map((v) => v.length))
    return String(Math.max(...nums.map(Number)) + 1).padStart(width, '0')
  }

  const DUTY_IDS = new Set(DUTIES.map((d) => d.id))
  const duties = (v) => {
    if (v === undefined) return []
    if (!Array.isArray(v) || v.some((d) => !DUTY_IDS.has(d))) throw bad('担当の指定が正しくありません')
    return [...new Set(v)]
  }
  const POS_IDS = new Set(POSITIONS.map((x) => x.id))
  const position = (v) => {
    if (v === undefined || v === null || v === '') return ''
    if (!POS_IDS.has(v)) throw bad('ポジションの指定が正しくありません')
    return v
  }
  const loadSettings = () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'schedule'").get()
    return normalizeSettings(row ? JSON.parse(row.value) : null)
  }
  const staffKind = (v) => {
    if (v !== 'part' && v !== 'employee') throw bad('区分が正しくありません')
    return v
  }

  function requireUser(req) {
    const user = getSessionUser(db, parseCookies(req)[COOKIE])
    if (!user) throw new HttpError(401, 'ログインしてください')
    return user
  }
  function requireManager(req) {
    const user = requireUser(req)
    if (user.role !== 'manager') throw new HttpError(403, '店長のみ操作できます')
    return user
  }

  // ---- routes ----
  const routes = []
  const route = (method, pattern, handler) => {
    const keys = []
    const re = new RegExp(
      '^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$',
    )
    routes.push({ method, re, keys, handler })
  }

  route('GET', '/api/status', () => ({ initialized: hasUsers() }))

  // 初回セットアップ：最初の店長アカウントを作る（ユーザーが1人もいないときだけ）
  route('POST', '/api/setup', async (req, res) => {
    const body = await readJson(req)
    if (hasUsers()) throw new HttpError(409, 'すでにセットアップ済みです')
    const id = randomUUID()
    db.prepare(
      "INSERT INTO users (id, login_id, name, role, password_hash) VALUES (?, ?, ?, 'manager', ?)",
    ).run(id, loginId(body.loginId), str(body.name, '名前', 50), hashPassword(password(body.password)))
    const s = createSession(db, id)
    res.setHeader('Set-Cookie', sessionCookie(s.token, s.maxAge))
    return { ok: true }
  })

  route('POST', '/api/login', async (req, res) => {
    const ip = clientIp(req)
    if (loginBlocked(ip)) throw new HttpError(429, 'ログイン失敗が多すぎます。しばらくしてから試してください')
    const body = await readJson(req)
    const row = db
      .prepare('SELECT id, password_hash, status FROM users WHERE login_id = ?')
      .get(typeof body.loginId === 'string' ? normalizeNumber(body.loginId) : '')
    if (!row || typeof body.password !== 'string' || !verifyPassword(body.password, row.password_hash)) {
      recordLoginFailure(ip)
      throw new HttpError(401, '管理番号かパスワードが違います')
    }
    clearLoginFailures(ip)
    if (row.status === 'pending') throw new HttpError(403, '店長の承認待ちです。承認されるとログインできます')
    const s = createSession(db, row.id)
    res.setHeader('Set-Cookie', sessionCookie(s.token, s.maxAge))
    return { ok: true }
  })

  route('POST', '/api/logout', (req, res) => {
    const token = parseCookies(req)[COOKIE]
    if (token) deleteSession(db, token)
    res.setHeader('Set-Cookie', sessionCookie('', 0))
    return { ok: true }
  })

  route('GET', '/api/me', (req) => requireUser(req))

  route('POST', '/api/me/password', async (req) => {
    const user = requireUser(req)
    const body = await readJson(req)
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)
    if (typeof body.current !== 'string' || !verifyPassword(body.current, row.password_hash)) {
      throw bad('今のパスワードが違います')
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password(body.next)), user.id)
    return { ok: true }
  })

  // 画面表示に必要なデータをまとめて返す。スタッフには自分の希望だけ返す
  route('GET', '/api/data', (req) => {
    const user = requireUser(req)
    const isManager = user.role === 'manager'
    const shifts = db
      .prepare('SELECT id, staff_id AS staffId, date, start_time AS start, end_time AS end, duties, position, reason FROM shifts')
      .all()
      .map(({ reason, ...r }) => ({
        ...r,
        duties: r.duties ? r.duties.split(',') : [],
        position: r.position || undefined,
        // AIの配置理由は店長にだけ
        ...(isManager && reason ? { reasons: reason.split('\n') } : {}),
      }))
    const requests = db
      .prepare(
        `SELECT id, staff_id AS staffId, date, kind, start_time AS start, end_time AS end,
                start_time2 AS start2, end_time2 AS end2, note FROM requests
          ${isManager ? '' : 'WHERE staff_id = ?'}`,
      )
      .all(...(isManager ? [] : [user.id]))
      .map((r) => {
        const o = { ...r }
        for (const k of ['start', 'end', 'start2', 'end2', 'note']) if (o[k] === null) delete o[k]
        return o
      })
    const notes = db
      .prepare('SELECT staff_id AS staffId, week_start AS weekStart, note FROM week_notes')
      .all()
      .map((r) => ({ ...r }))
    const locks = db
      .prepare('SELECT week_start AS weekStart, locked_at AS lockedAt, locked_by AS lockedBy FROM week_locks')
      .all()
      .map((r) => ({ ...r }))
    // スキルは店長にだけ返す（スタッフ本人や他のスタッフには見せない）
    let staff = staffRows()
    if (isManager) {
      const skills = new Map()
      for (const r of db.prepare('SELECT staff_id, position, level FROM staff_skills').all()) {
        if (!skills.has(r.staff_id)) skills.set(r.staff_id, {})
        skills.get(r.staff_id)[r.position] = r.level
      }
      staff = staff.map((s) => ({ ...s, skills: skills.get(s.id) ?? {} }))
    }
    const marks = db
      .prepare('SELECT staff_id AS staffId, date FROM cell_marks')
      .all()
      .map((r) => ({ ...r }))
    return { staff, shifts, requests, notes, locks, marks, breaks: loadSettings().breaks, ...(isManager ? { settings: loadSettings(), pending: pendingRows(), nextLoginId: nextLoginId() } : {}) }
  })

  route('POST', '/api/staff', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const id = randomUUID()
    const { n: count, mx } = db
      .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) AS mx FROM users WHERE role = 'staff'")
      .get()
    // 管理番号が空欄なら自動で割り振る
    const number = typeof body.loginId === 'string' && body.loginId.trim() ? loginId(body.loginId) : nextLoginId()
    try {
      db.prepare(
        `INSERT INTO users (id, login_id, name, role, kind, sort_order, color, password_hash)
         VALUES (?, ?, ?, 'staff', ?, ?, ?, ?)`,
      ).run(
        id,
        number,
        str(body.name, '名前', 50),
        staffKind(body.kind ?? 'part'),
        mx + 1,
        COLORS[count % COLORS.length],
        hashPassword(password(body.password)),
      )
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'その管理番号はすでに使われています')
      throw e
    }
    return { id, loginId: number }
  })

  // 本人によるスタッフ登録（店長が承認するまでログインできない）
  const registerTries = new Map()
  route('POST', '/api/register', async (req) => {
    if (!hasUsers()) throw new HttpError(409, '先に店長のアカウントを作成してください')
    // 同じ接続元からの大量登録を防ぐ（1時間に5件まで）
    const ip = clientIp(req)
    const now = Date.now()
    const recent = (registerTries.get(ip) ?? []).filter((t) => now - t < 3600_000)
    if (recent.length >= 5) throw new HttpError(429, '登録が多すぎます。しばらくしてから試してください')
    const body = await readJson(req)
    const number = loginId(body.loginId)
    const name = str(body.name, '名前', 50)
    const pw = password(body.password)
    const { n: count, mx } = db
      .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) AS mx FROM users WHERE role = 'staff'")
      .get()
    try {
      db.prepare(
        `INSERT INTO users (id, login_id, name, role, kind, sort_order, color, password_hash, status)
         VALUES (?, ?, ?, 'staff', 'part', ?, ?, ?, 'pending')`,
      ).run(randomUUID(), number, name, mx + 1, COLORS[count % COLORS.length], hashPassword(pw))
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'その管理番号はすでに使われています。店長に確認してください')
      throw e
    }
    registerTries.set(ip, [...recent, now])
    return { ok: true }
  })

  // 本人登録の承認（区分も決める）。却下は DELETE /api/staff/:id
  route('POST', '/api/staff/:id/approve', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const r = db
      .prepare("UPDATE users SET status = 'active', kind = ? WHERE id = ? AND role = 'staff' AND status = 'pending'")
      .run(staffKind(body.kind ?? 'part'), p.id)
    if (!r.changes) throw new HttpError(404, '承認待ちのスタッフが見つかりません')
    return { ok: true }
  })

  // 名前・区分の変更
  route('PATCH', '/api/staff/:id', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const cur = db.prepare("SELECT name, kind FROM users WHERE id = ? AND role = 'staff'").get(p.id)
    if (!cur) throw new HttpError(404, 'スタッフが見つかりません')
    db.prepare('UPDATE users SET name = ?, kind = ? WHERE id = ?').run(
      body.name === undefined ? cur.name : str(body.name, '名前', 50),
      body.kind === undefined ? cur.kind : staffKind(body.kind),
      p.id,
    )
    return { ok: true }
  })

  // シフト表での並び順を1つ上/下へ
  route('POST', '/api/staff/:id/move', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const list = staffRows()
    const i = list.findIndex((s) => s.id === p.id)
    const j = body.dir === 'up' ? i - 1 : i + 1
    if (i < 0) throw new HttpError(404, 'スタッフが見つかりません')
    if (j < 0 || j >= list.length) return { ok: true }
    ;[list[i], list[j]] = [list[j], list[i]]
    const upd = db.prepare('UPDATE users SET sort_order = ? WHERE id = ?')
    list.forEach((s, k) => upd.run(k + 1, s.id))
    return { ok: true }
  })

  // ポジションのスキル（1〜10）を設定。level が null なら未設定に戻す
  const POSITION_IDS = new Set(POSITIONS.map((x) => x.id))
  route('PUT', '/api/staff/:id/skills', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    if (!POSITION_IDS.has(body.position)) throw bad('ポジションの指定が正しくありません')
    const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'staff'").get(p.id)
    if (!staff) throw new HttpError(404, 'スタッフが見つかりません')
    if (body.level === null) {
      db.prepare('DELETE FROM staff_skills WHERE staff_id = ? AND position = ?').run(p.id, body.position)
    } else {
      const level = Number(body.level)
      if (!Number.isInteger(level) || level < 1 || level > SKILL_MAX) throw bad(`スキルは1〜${SKILL_MAX}で指定してください`)
      db.prepare(
        `INSERT INTO staff_skills (staff_id, position, level) VALUES (?, ?, ?)
         ON CONFLICT(staff_id, position) DO UPDATE SET level = excluded.level`,
      ).run(p.id, body.position, level)
    }
    return { ok: true }
  })

  route('DELETE', '/api/staff/:id', (req, _res, p) => {
    requireManager(req)
    db.prepare("DELETE FROM users WHERE id = ? AND role = 'staff'").run(p.id)
    return { ok: true }
  })

  // 店長がスタッフのパスワードを再設定（忘れたとき用）
  route('POST', '/api/staff/:id/password', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const r = db
      .prepare("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'staff'")
      .run(hashPassword(password(body.password)), p.id)
    if (!r.changes) throw new HttpError(404, 'スタッフが見つかりません')
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(p.id)
    return { ok: true }
  })

  // その日を含む週の月曜（YYYY-MM-DD）
  const weekStartOf = (d) => {
    const [y, m, day] = d.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, day))
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7))
    return dt.toISOString().slice(0, 10)
  }
  // 斜線（休み）の日か
  const isDayOff = (staffId, d) => Boolean(db.prepare('SELECT 1 FROM cell_marks WHERE staff_id = ? AND date = ?').get(staffId, d))
  const isLocked = (d) => Boolean(db.prepare('SELECT 1 FROM week_locks WHERE week_start = ?').get(weekStartOf(d)))

  /**
   * シフトの変更権限：
   * - 店長はいつでも全員分を変更できる
   * - スタッフは自分の行だけ、かつ店長が確定していない週だけ変更できる（担当は変えられない）
   */
  function checkShiftEdit(user, staffId, d) {
    if (user.role === 'manager') return
    if (staffId !== user.id) throw new HttpError(403, '自分のシフトしか変更できません')
    if (isLocked(d)) throw new HttpError(403, 'この週のシフトは店長が確定済みのため変更できません')
  }

  route('PUT', '/api/shifts/:id', async (req, _res, p) => {
    const user = requireUser(req)
    const body = await readJson(req)
    const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'staff'").get(String(body.staffId))
    if (!staff) throw bad('スタッフが見つかりません')
    const d = date(body.date)
    // 斜線（休み）の日にはシフトを入れない
    if (isDayOff(staff.id, d))
      throw new HttpError(409, 'この日は休み（斜線）です。シフトを入れる場合は、先に斜線を外してください')
    const existing = db
      .prepare('SELECT staff_id, date, duties, position, start_time, end_time, reason FROM shifts WHERE id = ?')
      .get(p.id)
    if (existing) checkShiftEdit(user, existing.staff_id, existing.date)
    checkShiftEdit(user, staff.id, d)
    // 担当は店長だけが決める。スタッフが時間を変えても担当はそのまま
    const dutyStr =
      user.role === 'manager' ? duties(body.duties).join(',') : existing && existing.date === d ? existing.duties : ''
    const startT = time(body.start)
    const endT = time(body.end)
    // AIの配置理由は、日付・時間・ポジションが変わっていなければ残す
    // ポジションも店長だけが決める
    const posStr =
      user.role === 'manager' ? position(body.position) : existing && existing.date === d ? existing.position : ''
    const keepReason =
      existing && existing.date === d && existing.start_time === startT && existing.end_time === endT && existing.position === posStr
        ? existing.reason
        : ''
    db.prepare(
      `INSERT INTO shifts (id, staff_id, date, start_time, end_time, duties, position, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET staff_id = excluded.staff_id, date = excluded.date,
         start_time = excluded.start_time, end_time = excluded.end_time, duties = excluded.duties,
         position = excluded.position, reason = excluded.reason`,
    ).run(p.id, staff.id, d, startT, endT, dutyStr, posStr, keepReason)
    return { ok: true }
  })

  route('DELETE', '/api/shifts/:id', (req, _res, p) => {
    const user = requireUser(req)
    const existing = db.prepare('SELECT staff_id, date FROM shifts WHERE id = ?').get(p.id)
    if (!existing) return { ok: true }
    checkShiftEdit(user, existing.staff_id, existing.date)
    db.prepare('DELETE FROM shifts WHERE id = ?').run(p.id)
    return { ok: true }
  })

  // マスの斜線（休み）をつける／外す。シフトの変更と同じ権限
  route('PUT', '/api/marks', async (req) => {
    const user = requireUser(req)
    const body = await readJson(req)
    const d = date(body.date)
    const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'staff'").get(String(body.staffId))
    if (!staff) throw bad('スタッフが見つかりません')
    checkShiftEdit(user, staff.id, d)
    if (body.on) {
      // シフトが入っている日を休みにする場合は、シフトを消してよいか確認してから
      const has = db.prepare('SELECT start_time, end_time FROM shifts WHERE staff_id = ? AND date = ?').all(staff.id, d)
      if (has.length && !body.removeShifts) {
        return { ok: false, needsConfirm: true, shifts: has.map((r) => ({ start: r.start_time, end: r.end_time })) }
      }
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM shifts WHERE staff_id = ? AND date = ?').run(staff.id, d)
        db.prepare('INSERT OR IGNORE INTO cell_marks (staff_id, date) VALUES (?, ?)').run(staff.id, d)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    } else db.prepare('DELETE FROM cell_marks WHERE staff_id = ? AND date = ?').run(staff.id, d)
    return { ok: true }
  })

  // 週の確定 / 確定解除（店長のみ）
  route('PUT', '/api/locks/:weekStart', (req, _res, p) => {
    const user = requireManager(req)
    const ws = date(p.weekStart)
    if (weekStartOf(ws) !== ws) throw bad('週の開始日（月曜）を指定してください')
    db.prepare('INSERT OR IGNORE INTO week_locks (week_start, locked_by) VALUES (?, ?)').run(ws, user.name)
    return { ok: true }
  })

  route('DELETE', '/api/locks/:weekStart', (req, _res, p) => {
    requireManager(req)
    db.prepare('DELETE FROM week_locks WHERE week_start = ?').run(p.weekStart)
    return { ok: true }
  })

  // 希望はスタッフ本人だけが出せる（1人1日1件）
  route('PUT', '/api/requests/:id', async (req, _res, p) => {
    const user = requireUser(req)
    if (user.role !== 'staff') throw new HttpError(403, 'シフト希望はスタッフが提出します')
    const body = await readJson(req)
    const kind = body.kind === 'available' || body.kind === 'unavailable' ? body.kind : null
    if (!kind) throw bad('希望の種類が正しくありません')
    const d = date(body.date)
    if (kind === 'available' && isDayOff(user.id, d))
      throw new HttpError(409, 'この日は休み（斜線）になっています。出勤できる場合は、先に斜線を外してください')
    const start = kind === 'available' ? time(body.start) : null
    const end = kind === 'available' ? time(body.end) : null
    // 2回目（任意）：午前＋午後のように分けて入りたいとき
    const hasSecond = kind === 'available' && body.start2 !== undefined && body.start2 !== null && body.start2 !== ''
    const start2 = hasSecond ? time(body.start2) : null
    const end2 = hasSecond ? time(body.end2) : null
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null
    db.prepare('DELETE FROM requests WHERE staff_id = ? AND date = ? AND id <> ?').run(user.id, d, p.id)
    const existing = db.prepare('SELECT staff_id FROM requests WHERE id = ?').get(p.id)
    if (existing && existing.staff_id !== user.id) throw new HttpError(403, '他の人の希望は変更できません')
    db.prepare(
      `INSERT INTO requests (id, staff_id, date, kind, start_time, end_time, start_time2, end_time2, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET date = excluded.date, kind = excluded.kind,
         start_time = excluded.start_time, end_time = excluded.end_time,
         start_time2 = excluded.start_time2, end_time2 = excluded.end_time2, note = excluded.note`,
    ).run(p.id, user.id, d, kind, start, end, start2, end2, note)
    return { ok: true }
  })

  route('DELETE', '/api/requests/:id', (req, _res, p) => {
    const user = requireUser(req)
    db.prepare('DELETE FROM requests WHERE id = ? AND staff_id = ?').run(p.id, user.id)
    return { ok: true }
  })

  // 担当の振り分け：その日の担当を指定のシフトに付け替える（shiftId が null なら担当なし）
  route('PUT', '/api/duties/:date/:dutyId', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const d = date(p.date)
    if (!DUTY_IDS.has(p.dutyId)) throw bad('担当の指定が正しくありません')
    const target =
      body.shiftId == null
        ? null
        : db.prepare('SELECT id FROM shifts WHERE id = ? AND date = ?').get(String(body.shiftId), d)
    if (body.shiftId != null && !target) throw bad('その日のシフトが見つかりません')

    const rows = db.prepare('SELECT id, duties FROM shifts WHERE date = ?').all(d)
    const upd = db.prepare('UPDATE shifts SET duties = ? WHERE id = ?')
    db.exec('BEGIN')
    try {
      for (const r of rows) {
        const list = r.duties ? r.duties.split(',') : []
        const has = list.includes(p.dutyId)
        const want = target?.id === r.id
        if (has === want) continue
        const next = want ? [...list, p.dutyId] : list.filter((x) => x !== p.dutyId)
        upd.run(next.join(','), r.id)
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return { ok: true }
  })

  // ---- AIシフト提案 ----
  const num = (v, min, max, name) => {
    const n = Number(v)
    if (!Number.isFinite(n) || n < min || n > max) throw bad(`${name}は${min}〜${max}で指定してください`)
    return n
  }

  const toMinutes = (t) => {
    const [h, m] = t.split(':').map(Number)
    return h * 60 + m
  }

  route('PUT', '/api/settings', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const bands = Array.isArray(body.bands) ? body.bands : []
    if (!bands.length || bands.length > 8) throw bad('時間帯は1〜8個にしてください')
    const clean = {
      open: time(body.open),
      close: time(body.close),
      minSkill: num(body.minSkill, 1, SKILL_MAX, '任せられるスキル'),
      veteranSkill: num(body.veteranSkill ?? 8, 1, SKILL_MAX, 'ベテランのスキル'),
      traineeMinSkill: num(body.traineeMinSkill ?? 3, 1, SKILL_MAX, '新人として入れるスキル'),
      includeNoRequest: Boolean(body.includeNoRequest),
      maxWeeklyHours: num(body.maxWeeklyHours, 1, 80, '週の上限時間'),
      minShiftHours: num(body.minShiftHours, 1, 12, '1回の最短時間'),
      maxShiftHours: num(body.maxShiftHours, 1, 16, '1回の最長時間'),
      usePatterns: body.usePatterns === undefined ? true : Boolean(body.usePatterns),
      patternWeeks: num(body.patternWeeks ?? 12, 1, 52, '学習する期間（週）'),
      unskilledAsCapable: body.unskilledAsCapable === undefined ? true : Boolean(body.unskilledAsCapable),
      breaks: (Array.isArray(body.breaks) ? body.breaks : [{ hours: 6, minutes: 30 }]).slice(0, 4).map((b) => ({
        hours: num(b.hours, 1, 16, '休憩の条件（時間）'),
        minutes: num(b.minutes, 0, 180, '休憩（分）'),
      })),
      bands: bands.map((b, i) => ({
        id: String(b.id ?? `b${i}`).slice(0, 20),
        label: str(b.label, '時間帯の名前', 10),
        start: time(b.start),
        end: time(b.end),
        peak: Boolean(b.peak),
        weekday: Object.fromEntries(POSITIONS.map((p) => [p.id, num(b.weekday?.[p.id] ?? 0, 0, 20, '必要人数')])),
        busy: Object.fromEntries(POSITIONS.map((p) => [p.id, num(b.busy?.[p.id] ?? 0, 0, 20, '必要人数')])),
      })),
      peaks: (Array.isArray(body.peaks) ? body.peaks : []).slice(0, 10).map((pk, i) => {
        const start = time(pk.start)
        const end = time(pk.end)
        if (toMinutes(end) <= toMinutes(start)) throw bad('ピークの終了は開始より後にしてください')
        return {
          id: String(pk.id ?? `peak${i}`).slice(0, 30),
          label: str(pk.label, 'ピークの名前', 12),
          start,
          end,
          days: ['all', 'weekday', 'busy'].includes(pk.days) ? pk.days : 'all',
          extra: Object.fromEntries(POSITIONS.map((p) => [p.id, num(pk.extra?.[p.id] ?? 0, 0, 20, 'ピークの追加人数')])),
        }
      }),
    }
    if (toMinutes(clean.close) <= toMinutes(clean.open)) throw bad('閉店は開店より後にしてください')
    for (const b of clean.bands) if (toMinutes(b.end) <= toMinutes(b.start)) throw bad(`${b.label}の終了は開始より後にしてください`)
    if (clean.minShiftHours > clean.maxShiftHours) throw bad('1回の最短時間が最長時間より長くなっています')
    if (clean.traineeMinSkill > clean.minSkill) throw bad('新人として入れるスキルは、一人前のスキル以下にしてください')
    if (clean.veteranSkill < clean.minSkill) throw bad('ベテランのスキルは、一人前のスキル以上にしてください')
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('schedule', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(JSON.stringify(clean))
    return { ok: true }
  })

  const weekDays = (ws) => {
    const [y, m, d] = ws.split('-').map(Number)
    return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10))
  }

  // 提案を作る（保存はしない）
  route('POST', '/api/proposal', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const ws = date(body.weekStart)
    if (weekStartOf(ws) !== ws) throw bad('週の開始日（月曜）を指定してください')
    const dayKeys = weekDays(ws)
    const skills = new Map()
    for (const r of db.prepare('SELECT staff_id, position, level FROM staff_skills').all()) {
      if (!skills.has(r.staff_id)) skills.set(r.staff_id, {})
      skills.get(r.staff_id)[r.position] = r.level
    }
    const staff = staffRows().map((s) => ({ ...s, skills: skills.get(s.id) ?? {} }))
    const requests = db
      .prepare(
        `SELECT staff_id AS staffId, date, kind, start_time AS start, end_time AS end,
                start_time2 AS start2, end_time2 AS end2 FROM requests WHERE date BETWEEN ? AND ?`,
      )
      .all(dayKeys[0], dayKeys[6])
      .map((r) => ({ ...r }))
    const existing = db
      .prepare(
        `SELECT id, staff_id AS staffId, date, start_time AS start, end_time AS end, position FROM shifts
          WHERE date BETWEEN ? AND ?`,
      )
      .all(dayKeys[0], dayKeys[6])
      .map((r) => ({ ...r, position: r.position || undefined }))
    const marks = db
      .prepare('SELECT staff_id AS staffId, date FROM cell_marks WHERE date BETWEEN ? AND ?')
      .all(dayKeys[0], dayKeys[6])
      .map((r) => ({ ...r }))
    // パターンの学習に使う過去のシフト
    const set = loadSettings()
    const histFrom = new Date(`${ws}T00:00:00Z`)
    histFrom.setUTCDate(histFrom.getUTCDate() - 7 * set.patternWeeks)
    const history = shiftsBetween(histFrom.toISOString().slice(0, 10), ws).filter((x) => x.date < ws)
    const result = proposeWeek({
      history,
      marks,
      dayKeys,
      staff,
      requests,
      existing,
      settings: set,
      mode: body.mode === 'replace' ? 'replace' : 'fill',
      seed: Number.isInteger(body.seed) ? body.seed : 1,
    })
    const coverage = Object.fromEntries(
      Object.entries(result.coverage).map(([d, c]) => [d, { busy: c.busy, bands: c.bands, shortages: c.shortages, overs: c.overs, warnings: c.warnings }]),
    )
    return { shifts: result.shifts, coverage, notes: result.notes }
  })

  // 提案をシフト表に反映する
  route('POST', '/api/proposal/apply', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const ws = date(body.weekStart)
    if (weekStartOf(ws) !== ws) throw bad('週の開始日（月曜）を指定してください')
    const dayKeys = weekDays(ws)
    const list = Array.isArray(body.shifts) ? body.shifts : []
    if (list.length > 500) throw bad('シフトが多すぎます')
    const staffIds = new Set(staffRows().map((s) => s.id))
    const rows = list.filter((s) => !isDayOff(String(s.staffId), String(s.date))).map((s) => {
      if (!staffIds.has(s.staffId)) throw bad('スタッフが見つかりません')
      const d = date(s.date)
      if (!dayKeys.includes(d)) throw bad('その週以外の日付が含まれています')
      const reason = Array.isArray(s.reasons) ? s.reasons.map((x) => String(x).slice(0, 200)).slice(0, 12).join('\n') : ''
      return [randomUUID(), s.staffId, d, time(s.start), time(s.end), position(s.position), reason]
    })
    const ins = db.prepare(
      "INSERT INTO shifts (id, staff_id, date, start_time, end_time, duties, position, reason) VALUES (?, ?, ?, ?, ?, '', ?, ?)",
    )
    db.exec('BEGIN')
    try {
      if (body.mode === 'replace') db.prepare('DELETE FROM shifts WHERE date BETWEEN ? AND ?').run(dayKeys[0], dayKeys[6])
      for (const r of rows) ins.run(...r)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return { ok: true, count: rows.length }
  })

  // ---- Excel 書き出し ----
  const sendXlsx = (res, buf, filename) => {
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      // ファイル名は英数字だけにする（日本語名はブラウザによって「download」になってしまうことがあるため）
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
    })
    res.end(buf)
  }
  const shiftsBetween = (from, to) =>
    db
      .prepare(
        'SELECT id, staff_id AS staffId, date, start_time AS start, end_time AS end, duties, position FROM shifts WHERE date BETWEEN ? AND ?',
      )
      .all(from, to)
      .map((r) => ({ ...r, duties: r.duties ? r.duties.split(',') : [] }))

  // 週のシフト表（紙と同じ形）。スタッフも見られる
  route('GET', '/api/export/week.xlsx', (req, res) => {
    requireUser(req)
    const q = new URL(req.url, 'http://x').searchParams
    const ws = date(q.get('weekStart') ?? '')
    if (weekStartOf(ws) !== ws) throw bad('週の開始日（月曜）を指定してください')
    const dayKeys = weekDays(ws)
    const buf = weekWorkbook({
      dayKeys,
      staff: staffRows(),
      shifts: shiftsBetween(dayKeys[0], dayKeys[6]),
      marks: db.prepare('SELECT staff_id AS staffId, date FROM cell_marks WHERE date BETWEEN ? AND ?').all(dayKeys[0], dayKeys[6]),
      notes: db.prepare('SELECT staff_id AS staffId, week_start AS weekStart, note FROM week_notes WHERE week_start = ?').all(ws),
      breaks: loadSettings().breaks,
    })
    sendXlsx(res, buf, `shift_${ws}.xlsx`)
  })

  // 月の勤務時間（給与計算用）。店長のみ
  route('GET', '/api/export/month.xlsx', (req, res) => {
    requireManager(req)
    const q = new URL(req.url, 'http://x').searchParams
    const m = /^(\d{4})-(\d{2})$/.exec(q.get('month') ?? '')
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw bad('月の指定が正しくありません（例：2026-12）')
    const year = Number(m[1])
    const month = Number(m[2])
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const buf = monthWorkbook({
      year,
      month,
      staff: staffRows(),
      shifts: shiftsBetween(`${m[1]}-${m[2]}-01`, `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}`),
      withPositions: true,
      breaks: loadSettings().breaks,
    })
    sendXlsx(res, buf, `kinmu_${year}-${String(month).padStart(2, '0')}.xlsx`)
  })

  // ---- 過去のシフトの取り込み（CSV） ----
  const historyPlan = (text) => {
    if (typeof text !== 'string' || text.length > 2_000_000) throw bad('取り込むデータが大きすぎるか、空です')
    const { weeks, errors } = parseHistoryCsv(text)
    if (!weeks.length) throw bad(errors[0] ?? '「週,2026-10-05」の行が見つかりません')
    const byName = new Map(
      db
        .prepare("SELECT id, name, status FROM users WHERE role = 'staff'")
        .all()
        .map((r) => [r.name, r]),
    )
    const unknown = new Map()
    for (const w of weeks)
      for (const r of w.rows) if (!byName.has(r.name) && !unknown.has(r.name)) unknown.set(r.name, r.kind ?? 'part')
    const summary = weeks.map((w) => ({
      weekStart: w.weekStart,
      shifts: w.rows.reduce((n, r) => n + r.shifts.length, 0),
      existing: db
        .prepare('SELECT COUNT(*) AS n FROM shifts WHERE date BETWEEN ? AND ?')
        .get(w.weekStart, weekDays(w.weekStart)[6]).n,
    }))
    return { weeks, errors, byName, unknown, summary }
  }

  // 取り込む前の確認（何も変更しない）
  route('POST', '/api/history/preview', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const { errors, unknown, summary } = historyPlan(body.text)
    return {
      weeks: summary,
      unknown: [...unknown.entries()].map(([name, kind]) => ({ name, kind })),
      errors,
    }
  })

  // 取り込む
  route('POST', '/api/history/import', async (req) => {
    requireManager(req)
    const body = await readJson(req)
    const { weeks, byName, unknown } = historyPlan(body.text)
    const create = Boolean(body.createMissing)
    const pw = create && unknown.size ? password(body.password) : null
    const mode = body.mode === 'replace' ? 'replace' : 'skip'
    const created = []
    let inserted = 0
    let skippedWeeks = 0
    db.exec('BEGIN')
    try {
      if (create) {
        for (const [name, kind] of unknown) {
          const id = randomUUID()
          const number = nextLoginId()
          const { n: count, mx } = db
            .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) AS mx FROM users WHERE role = 'staff'")
            .get()
          db.prepare(
            `INSERT INTO users (id, login_id, name, role, kind, sort_order, color, password_hash)
             VALUES (?, ?, ?, 'staff', ?, ?, ?, ?)`,
          ).run(id, number, name.slice(0, 50), kind, mx + 1, COLORS[count % COLORS.length], hashPassword(pw))
          byName.set(name, { id, name })
          created.push({ name, loginId: number })
        }
      }
      const ins = db.prepare(
        "INSERT INTO shifts (id, staff_id, date, start_time, end_time, duties, position, reason) VALUES (?, ?, ?, ?, ?, '', '', '')",
      )
      for (const w of weeks) {
        const end = weekDays(w.weekStart)[6]
        const has = db.prepare('SELECT COUNT(*) AS n FROM shifts WHERE date BETWEEN ? AND ?').get(w.weekStart, end).n
        if (has && mode === 'skip') {
          skippedWeeks++
          continue
        }
        if (has) db.prepare('DELETE FROM shifts WHERE date BETWEEN ? AND ?').run(w.weekStart, end)
        for (const r of w.rows) {
          const st = byName.get(r.name)
          if (!st) continue
          for (const sh of r.shifts) {
            ins.run(randomUUID(), st.id, sh.date, sh.start, sh.end)
            inserted++
          }
        }
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return { inserted, created, skippedWeeks, notImported: create ? [] : [...unknown.keys()] }
  })

  // シフト表の備考（空文字なら削除）
  route('PUT', '/api/notes/:staffId/:weekStart', async (req, _res, p) => {
    requireManager(req)
    const body = await readJson(req)
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : ''
    date(p.weekStart)
    if (!note) {
      db.prepare('DELETE FROM week_notes WHERE staff_id = ? AND week_start = ?').run(p.staffId, p.weekStart)
    } else {
      const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'staff'").get(p.staffId)
      if (!staff) throw new HttpError(404, 'スタッフが見つかりません')
      db.prepare(
        `INSERT INTO week_notes (staff_id, week_start, note) VALUES (?, ?, ?)
         ON CONFLICT(staff_id, week_start) DO UPDATE SET note = excluded.note`,
      ).run(p.staffId, p.weekStart, note)
    }
    return { ok: true }
  })

  // ---- static files (ビルド済みの画面) ----
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
  }

  async function serveStatic(req, res, pathname) {
    const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '')
    let file = join(DIST, safe)
    if (!file.startsWith(DIST)) file = join(DIST, 'index.html')
    try {
      if (!(await stat(file)).isFile()) throw new Error()
    } catch {
      file = join(DIST, 'index.html') // SPA のフォールバック
    }
    try {
      const body = await readFile(file)
      res.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': file.includes(`${join(DIST, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('画面がビルドされていません。先に npm run build を実行してください。')
    }
  }

  // ---- main handler ----
  return async function handler(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    // サブパス公開：/komeda/... を /... として扱う（プロキシ側で取り除いてある場合はそのまま）
    if (BASE_PATH) {
      if (url.pathname === BASE_PATH) {
        // 末尾の / がないと画面から見た相対パスがずれるので付け直す
        res.writeHead(301, { Location: BASE_PATH + '/' + url.search })
        return res.end()
      }
      if (url.pathname.startsWith(BASE_PATH + '/')) url.pathname = url.pathname.slice(BASE_PATH.length)
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'same-origin')

    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method Not Allowed' })
      return serveStatic(req, res, url.pathname)
    }

    for (const r of routes) {
      const m = r.re.exec(url.pathname)
      if (!m || r.method !== req.method) continue
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]))
      try {
        const result = await r.handler(req, res, params)
        if (res.headersSent || res.writableEnded) return // ファイルのダウンロードなど、自分で返した場合
        return send(res, 200, result)
      } catch (e) {
        if (e instanceof HttpError) return send(res, e.status, { error: e.message })
        console.error(e)
        return send(res, 500, { error: 'サーバーでエラーが発生しました' })
      }
    }
    send(res, 404, { error: 'Not Found' })
  }
}

// 直接実行されたときだけサーバーを起動（テストからは createApp を使う）
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let db
  try {
    db = openDb(DB_FILE)
  } catch (e) {
    console.error(`\nデータベースを開けませんでした: ${DB_FILE}`)
    console.error('フォルダが存在するか、このユーザーに書き込み権限があるか確認してください。')
    console.error(`（${e.message}）\n`)
    process.exit(1)
  }
  createServer(createApp(db)).listen(PORT, HOST, () => {
    console.log(`シフト管理サーバー起動: http://localhost:${PORT}${BASE_PATH}/  (DB: ${DB_FILE})`)
  })
}
