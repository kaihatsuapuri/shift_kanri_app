export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

export function toDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 指定日を含む週の月曜日 */
export function startOfWeek(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diff = (r.getDay() + 6) % 7
  r.setDate(r.getDate() - diff)
  return r
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

/** 月カレンダー用：月曜始まりで、その月を含む週の日付をすべて返す */
export function monthGridDays(month: Date): Date[] {
  const first = startOfMonth(month)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
  const start = startOfWeek(first)
  const end = addDays(startOfWeek(last), 6)
  const days: Date[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d)
  return days
}

/** "HH:mm" 同士の差（時間）。終了が開始以前なら日跨ぎとみなす */
export function hoursBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  let mins = eh * 60 + em - (sh * 60 + sm)
  if (mins <= 0) mins += 24 * 60
  return mins / 60
}

export function formatDateJa(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return `${m}/${d}(${WEEKDAYS[date.getDay()]})`
}

/** "06:30" → 6.5 */
export function toHours(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h + m / 60
}

function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100)
}

/** シフト表の表記："06:30","14:00" → "6.5-14"（日跨ぎの 0 時は 24 と表示） */
export function formatRange(start: string, end: string): string {
  const s = toHours(start)
  let e = toHours(end)
  if (e <= s) e += 24
  return `${fmtNum(s)}-${fmtNum(e)}`
}

/** 数値の時間表示（49.5 など） */
export function fmtHours(n: number): string {
  return fmtNum(n)
}

function parseTime(raw: string): string | null {
  const t = raw.trim()
  let h: number
  let m: number
  const colon = /^(\d{1,2}):(\d{2})$/.exec(t)
  if (colon) {
    h = Number(colon[1])
    m = Number(colon[2])
  } else if (/^\d{1,2}(\.\d+)?$/.test(t)) {
    const v = Number(t)
    h = Math.floor(v)
    m = Math.round((v - h) * 60)
  } else return null
  if (h === 24 && m === 0) h = 0
  if (h > 23 || m > 59) return null
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** "6.5-14" や "6:30〜14:00" を {start, end} に。全角も可 */
export function parseRange(raw: string): { start: string; end: string } | null {
  const t = raw
    .replace(/[０-９．：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[〜～~ー－―−‐‑–—]/g, '-')
    .replace(/\s/g, '')
  const parts = t.split('-')
  if (parts.length !== 2) return null
  const start = parseTime(parts[0])
  const end = parseTime(parts[1])
  if (!start || !end || start === end) return null
  return { start, end }
}

/** 希望の時間表示："6.5-9 / 17-21.5" */
export function formatRequestTimes(r: { start?: string; end?: string; start2?: string; end2?: string }): string {
  const list: string[] = []
  if (r.start && r.end) list.push(formatRange(r.start, r.end))
  if (r.start2 && r.end2) list.push(formatRange(r.start2, r.end2))
  return list.join(' / ')
}
