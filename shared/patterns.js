// 過去のシフトの取り込み（CSV）と、パターンの学習（サーバーと画面の両方から使う）
//
// 取り込み用 CSV の形（Excel で作って「CSV UTF-8」で保存したものでも可）：
//   週,2026-10-05
//   名前,月,火,水,木,金,土,日,区分
//   スタッフA,,6.5-14,7.5-15,,6.5-14,,6.5-14,
//   スタッフB,,,6.5-9,6.5-9/14-19,,,7-15,          ← 1日2回は「/」で区切る
//   スタッフC,6.5-14,6.5-13,6.5-12,6.5-13,6.5-12,6.5-13,6.5-13,社員
//   週,2026-10-12
//   ...
// 時間は 6.5-14 / 8:30-14 / 全角 どれでも可。空欄は休み。

const pad = (n) => String(n).padStart(2, '0')
const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
const num = (n) => String(Math.round(n * 100) / 100)
const WD = ['日', '月', '火', '水', '木', '金', '土']

const half = (s) =>
  String(s ?? '')
    .replace(/[０-９．：Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[〜～~ー－―−‐‑–—]/g, '-')
    .replace(/[／]/g, '/')
    .replace(/[\s　]/g, '')

function parseTime(t) {
  let h
  let m
  const c = /^(\d{1,2}):(\d{2})$/.exec(t)
  if (c) {
    h = Number(c[1])
    m = Number(c[2])
  } else if (/^\d{1,2}(\.\d+)?$/.test(t)) {
    const v = Number(t)
    h = Math.floor(v)
    m = Math.round((v - h) * 60)
  } else return null
  if (h === 24 && m === 0) h = 0
  if (h > 23 || m > 59) return null
  return `${pad(h)}:${pad(m)}`
}

/** "6.5-14" → {start:"06:30", end:"14:00"} */
export function parseRangeText(raw) {
  const p = half(raw).split('-')
  if (p.length !== 2) return null
  const start = parseTime(p[0])
  const end = parseTime(p[1])
  if (!start || !end || start === end) return null
  return { start, end }
}

/** CSV の1行を分ける（"..." で囲んだ値にも対応） */
function splitCsvLine(line) {
  const out = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',' || ch === '\t') {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

const addDaysKey = (key, n) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const dowOf = (key) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/**
 * 取り込み用 CSV を読む
 * @returns {{ weeks: {weekStart: string, rows: {name: string, kind?: 'part'|'employee', shifts: {date,start,end}[]}[]}[], errors: string[] }}
 */
export function parseHistoryCsv(text) {
  const weeks = []
  const errors = []
  let cur = null
  const lines = String(text ?? '')
    .replace(/^﻿/, '')
    .split(/\r?\n/)
  lines.forEach((line, i) => {
    const cells = splitCsvLine(line).map((c) => c.trim())
    if (!cells.some(Boolean)) return
    const head = half(cells[0])
    if (head === '週' || cells[0] === '週') {
      const d = half(cells[1]).replace(/\//g, '-')
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(d)
      if (!m) return errors.push(`${i + 1}行目：週の日付が読めません（例：週,2026-10-05）`)
      const key = `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`
      if (dowOf(key) !== 1) return errors.push(`${i + 1}行目：${key} は月曜日ではありません`)
      cur = { weekStart: key, rows: [] }
      weeks.push(cur)
      return
    }
    if (cells[0] === '名前') return
    if (!cur) return errors.push(`${i + 1}行目：先に「週,2026-10-05」の行が必要です`)
    const name = cells[0]
    if (!name) return
    // 「Aさん①」「Aさん②」は同じ人の1回目・2回目として扱う
    const baseName = name.replace(/[①②③④⑤]$/, '')
    const kindCell = cells[8] ?? ''
    const kind = /社員/.test(kindCell) ? 'employee' : /アルバイト|パート/.test(kindCell) ? 'part' : undefined
    let row = cur.rows.find((r) => r.name === baseName)
    if (!row) {
      row = { name: baseName, kind, shifts: [] }
      cur.rows.push(row)
    } else if (kind) row.kind = kind
    for (let d = 0; d < 7; d++) {
      const raw = cells[d + 1] ?? ''
      if (!half(raw)) continue
      for (const part of half(raw).split('/')) {
        if (!part) continue
        const r = parseRangeText(part)
        if (!r) {
          errors.push(`${i + 1}行目（${name}・${WD[(d + 1) % 7]}）：「${part}」が読めません`)
          continue
        }
        row.shifts.push({ date: addDaysKey(cur.weekStart, d), ...r })
      }
    }
  })
  return { weeks, errors }
}

/**
 * パターンの学習：過去のシフトから、スタッフごと・曜日ごとのよくある勤務を出す
 * @param {{ shifts: {staffId,date,start,end}[], before: string, weeks?: number }} o
 *   before より前の weeks 週ぶんを見る（シフトが1件もない週は数えない）
 * @returns {Map<string, { weeks: number, avgWeekHours: number, avgDays: number,
 *   dow: { count: number, freq: number, start?: string, end?: string, label?: string }[] }>}
 */
export function learnPatterns({ shifts, before, weeks = 12 }) {
  const from = addDaysKey(before, -7 * weeks)
  const past = shifts.filter((s) => s.date >= from && s.date < before)
  const weekKey = (d) => addDaysKey(d, -((dowOf(d) + 6) % 7))
  const observedWeeks = new Set(past.map((s) => weekKey(s.date)))
  const W = observedWeeks.size
  const out = new Map()
  if (!W) return out
  const byStaff = new Map()
  for (const s of past) {
    if (!byStaff.has(s.staffId)) byStaff.set(s.staffId, [])
    byStaff.get(s.staffId).push(s)
  }
  for (const [staffId, list] of byStaff) {
    const dow = Array.from({ length: 7 }, () => ({ count: 0, freq: 0, items: [] }))
    const daySet = new Set()
    let minutes = 0
    for (const s of list) {
      let m = toMin(s.end) - toMin(s.start)
      if (m <= 0) m += 1440
      minutes += m
      const key = `${s.date}`
      if (!daySet.has(key)) {
        daySet.add(key)
        dow[dowOf(s.date)].count++
      }
      dow[dowOf(s.date)].items.push(s)
    }
    const res = dow.map((d) => {
      const r = { count: d.count, freq: d.count / W }
      if (d.items.length) {
        // いちばん多い時間（同じ回数なら長い方）。なければ開始・終了の中央値
        const tally = new Map()
        for (const s of d.items) tally.set(`${s.start}-${s.end}`, (tally.get(`${s.start}-${s.end}`) ?? 0) + 1)
        const [best, n] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]
        let start
        let end
        if (n >= 2 || tally.size === 1) [start, end] = best.split('-')
        else {
          const med = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)]
          start = fromMin(Math.round(med(d.items.map((s) => toMin(s.start))) / 30) * 30)
          end = fromMin(Math.round(med(d.items.map((s) => toMin(s.end))) / 30) * 30)
        }
        r.start = start
        r.end = end
        r.label = `${num(toMin(start) / 60)}-${num(toMin(end) / 60)}`
      }
      return r
    })
    out.set(staffId, { weeks: W, avgWeekHours: minutes / 60 / W, avgDays: daySet.size / W, dow: res })
  }
  return out
}

export const WEEKDAY_LABELS = WD
