import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const SESSION_DAYS = 30

export function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(password, stored) {
  const [algo, saltB64, hashB64] = stored.split('$')
  if (algo !== 'scrypt') return false
  const expected = Buffer.from(hashB64, 'base64')
  const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length)
  return timingSafeEqual(expected, actual)
}

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt)
  return { token, maxAge: SESSION_DAYS * 24 * 60 * 60 }
}

export function getSessionUser(db, token) {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT u.id, u.login_id, u.name, u.role, u.color, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ?`,
    )
    .get(token)
  if (!row) return null
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  return { id: row.id, loginId: row.login_id, name: row.name, role: row.role, color: row.color }
}

export function deleteSession(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

/** 同じIPからのログイン失敗が多すぎるときに弾く（簡易） */
const failures = new Map()
export function loginBlocked(ip) {
  const f = failures.get(ip)
  if (!f) return false
  if (Date.now() - f.first > 15 * 60 * 1000) {
    failures.delete(ip)
    return false
  }
  return f.count >= 10
}
export function recordLoginFailure(ip) {
  const f = failures.get(ip)
  if (!f || Date.now() - f.first > 15 * 60 * 1000) failures.set(ip, { first: Date.now(), count: 1 })
  else f.count++
}
export function clearLoginFailures(ip) {
  failures.delete(ip)
}
