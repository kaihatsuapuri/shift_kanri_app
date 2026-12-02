import type { Shift } from '../types'
import type { Preset } from '../components/TimeRangePicker'
import { learnPatterns } from '../../shared/patterns.js'

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const dec = (t: string) => String(Math.round((toMin(t) / 60) * 100) / 100)
const label = (s: string, e: string) => `${dec(s)}-${dec(e)}`
const dowOf = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}
const WD = ['日', '月', '火', '水', '木', '金', '土']

/**
 * よく使う時間のボタン（最大6つ）
 * 1. その人のその曜日の「いつもの時間」
 * 2. その人がよく入る時間
 * 3. お店全体でよく使われている時間
 */
export function buildPresets(shifts: Shift[], staffId: string, date: string, weeks = 12): Preset[] {
  const out: Preset[] = []
  const seen = new Set<string>()
  const push = (start: string, end: string, hint?: string) => {
    const k = `${start}-${end}`
    if (seen.has(k) || out.length >= 6) return
    seen.add(k)
    out.push({ label: label(start, end), start, end, hint })
  }
  const pt = learnPatterns({ shifts, before: date, weeks }).get(staffId)
  const dp = pt?.dow[dowOf(date)]
  if (dp?.start && dp.end && dp.count) push(dp.start, dp.end, `いつもの${WD[dowOf(date)]}曜`)

  const count = (list: Shift[]) => {
    const m = new Map<string, number>()
    for (const s of list) m.set(`${s.start}|${s.end}`, (m.get(`${s.start}|${s.end}`) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  for (const [k] of count(shifts.filter((s) => s.staffId === staffId)).slice(0, 3)) {
    const [s, e] = k.split('|')
    push(s, e, 'よく入る')
  }
  for (const [k] of count(shifts)) {
    const [s, e] = k.split('|')
    push(s, e)
  }
  return out
}
