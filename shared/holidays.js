// 日本の祝日（内閣府の「国民の祝日に関する法律」に基づき計算。ネット接続不要）
// 対応：固定日・ハッピーマンデー・春分/秋分・振替休日・国民の休日（1980〜2099年）

const cache = new Map()

const pad = (n) => String(n).padStart(2, '0')
const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`

/** その月の第 n 月曜日 */
function nthMonday(y, m, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const offset = (8 - first) % 7 // 最初の月曜まで
  return 1 + offset + (n - 1) * 7
}

function springEquinox(y) {
  return Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))
}
function autumnEquinox(y) {
  return Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))
}

function build(y) {
  const h = new Map()
  const add = (m, d, name) => h.set(key(y, m, d), name)
  add(1, 1, '元日')
  add(1, nthMonday(y, 1, 2), '成人の日')
  add(2, 11, '建国記念の日')
  add(2, 23, '天皇誕生日')
  add(3, springEquinox(y), '春分の日')
  add(4, 29, '昭和の日')
  add(5, 3, '憲法記念日')
  add(5, 4, 'みどりの日')
  add(5, 5, 'こどもの日')
  add(7, nthMonday(y, 7, 3), '海の日')
  add(8, 11, '山の日')
  add(9, nthMonday(y, 9, 3), '敬老の日')
  add(9, autumnEquinox(y), '秋分の日')
  add(10, nthMonday(y, 10, 2), 'スポーツの日')
  add(11, 3, '文化の日')
  add(11, 23, '勤労感謝の日')

  const base = [...h.keys()].sort()
  // 国民の休日：祝日に挟まれた平日
  for (const k of base) {
    const d = new Date(k + 'T00:00:00Z')
    const next = new Date(d)
    next.setUTCDate(d.getUTCDate() + 1)
    const after = new Date(d)
    after.setUTCDate(d.getUTCDate() + 2)
    const nk = next.toISOString().slice(0, 10)
    if (!h.has(nk) && h.has(after.toISOString().slice(0, 10)) && next.getUTCDay() !== 0) h.set(nk, '国民の休日')
  }
  // 振替休日：日曜の祝日の後の最初の平日
  for (const k of [...h.keys()].sort()) {
    const d = new Date(k + 'T00:00:00Z')
    if (d.getUTCDay() !== 0) continue
    const n = new Date(d)
    do n.setUTCDate(n.getUTCDate() + 1)
    while (h.has(n.toISOString().slice(0, 10)))
    h.set(n.toISOString().slice(0, 10), '振替休日')
  }
  return h
}

/** "YYYY-MM-DD" が祝日なら名前、そうでなければ undefined */
export function holidayName(dateKey) {
  const y = Number(dateKey.slice(0, 4))
  if (!cache.has(y)) cache.set(y, build(y))
  return cache.get(y).get(dateKey)
}

/** 土日または祝日か */
export function isBusyDay(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return dow === 0 || dow === 6 || Boolean(holidayName(dateKey))
}
