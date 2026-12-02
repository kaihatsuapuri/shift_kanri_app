// Excel 書き出しの中身（週のシフト表・月の勤務時間）
import { buildXlsx } from './xlsx.js'
import { DUTIES } from '../shared/duties.js'
import { POSITIONS } from '../shared/positions.js'
import { holidayName } from '../shared/holidays.js'
import { breakMinutes, DEFAULT_BREAKS, netHours, spanMinutes } from '../shared/hours.js'

const WD = ['日', '月', '火', '水', '木', '金', '土']
const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
// 合計は実働時間（休憩を引いた時間）。紙のシフト表と同じ
let BREAKS = DEFAULT_BREAKS
const shiftHours = (s) => netHours(s, BREAKS)
const num = (n) => String(Math.round(n * 100) / 100)
/** "06:30","14:00" → "6.5-14"（紙のシフト表と同じ書き方） */
const range = (s) => {
  const a = toMin(s.start) / 60
  let b = toMin(s.end) / 60
  if (b <= a) b += 24
  return `${num(a)}-${num(b)}`
}
const dateOf = (k) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const dutyMark = new Map(DUTIES.map((d) => [d.id, d.label[0]]))
const posLabel = new Map(POSITIONS.map((p) => [p.id, p.label]))

const RED = 'C0392B'
const BLUE = '1F5FBF'
const base = { border: true, align: 'center', valign: 'center' }

/** 週のシフト表（紙のシフト表と同じ形） */
export function weekWorkbook({ dayKeys, staff, shifts, marks, notes, breaks = DEFAULT_BREAKS }) {
  BREAKS = breaks
  const inWeek = shifts.filter((s) => dayKeys.includes(s.date))
  const parts = staff.filter((s) => s.kind !== 'employee')
  const employees = staff.filter((s) => s.kind === 'employee')
  const partIds = new Set(parts.map((s) => s.id))
  const noteOf = (id) => notes.find((n) => n.staffId === id && n.weekStart === dayKeys[0])?.note ?? ''
  const slashed = (id, d) => marks.some((m) => m.staffId === id && m.date === d)
  const ncol = dayKeys.length + 2

  const rows = []
  const heights = {}
  rows.push([{ v: 'シ フ ト 表', s: { bold: true, size: 16, align: 'center' } }])
  heights[0] = 28
  rows.push([
    { v: `${dayKeys[0].slice(0, 4)}年`, s: { align: 'left' } },
    null,
    {
      v: `担当：${DUTIES.map((d) => `(${d.label[0]})=${d.label}`).join('　')}　／斜線=休み`,
      s: { align: 'right', size: 9 },
    },
  ])
  rows.push([
    { v: '', s: { ...base, fill: 'F2F2F2' } },
    ...dayKeys.map((k) => {
      const d = dateOf(k)
      const hol = holidayName(k)
      const dow = d.getUTCDay()
      return {
        v: `${d.getUTCMonth() + 1}/${d.getUTCDate()}\n(${WD[dow]})${hol ? `\n${hol}` : ''}`,
        s: { ...base, wrap: true, fill: 'F2F2F2', bold: true, color: hol || dow === 0 ? RED : dow === 6 ? BLUE : undefined },
      }
    }),
    { v: '備 考', s: { ...base, fill: 'F2F2F2', bold: true } },
  ])
  heights[2] = dayKeys.some((k) => holidayName(k)) ? 46 : 32

  const staffRow = (st) => {
    let maxLines = 1
    const cells = dayKeys.map((k) => {
      const list = inWeek.filter((s) => s.staffId === st.id && s.date === k).sort((a, b) => a.start.localeCompare(b.start))
      maxLines = Math.max(maxLines, list.length)
      const text = list
        .map((s) => range(s) + (s.duties ?? []).map((id) => `(${dutyMark.get(id) ?? '?'})`).join(''))
        .join('\n')
      return { v: text, s: { ...base, wrap: true, diagonal: slashed(st.id, k) } }
    })
    const hours = inWeek.filter((s) => s.staffId === st.id).reduce((n, s) => n + shiftHours(s), 0)
    const note = noteOf(st.id)
    const remarks = st.kind === 'employee' ? [num(hours), note].filter(Boolean).join('\n') : note
    rows.push([{ v: st.name, s: { ...base } }, ...cells, { v: remarks, s: { ...base, wrap: true, size: 10 } }])
    heights[rows.length - 1] = Math.max(24, maxLines * 16 + 6, remarks.includes('\n') ? 34 : 0)
  }
  parts.forEach(staffRow)
  if (employees.length) {
    rows.push([])
    heights[rows.length - 1] = 8
    employees.forEach(staffRow)
  }

  const dayTotal = (k, onlyParts) =>
    inWeek.filter((s) => s.date === k && (!onlyParts || partIds.has(s.staffId))).reduce((n, s) => n + shiftHours(s), 0)
  const partTotals = dayKeys.map((k) => dayTotal(k, true))
  const allTotals = dayKeys.map((k) => dayTotal(k, false))
  const sum = (a) => a.reduce((x, y) => x + y, 0)
  const tot = { ...base } // 標準の表示（36 / 48.5）
  rows.push([
    { v: '合 計', s: { ...base, bold: true, top: 'medium' } },
    ...partTotals.map((h) => ({ v: h, s: { ...tot, top: 'medium' } })),
    { v: sum(partTotals), s: { ...tot, bold: true, top: 'medium' } },
  ])
  rows.push([
    { v: '(総合計)', s: { ...base, size: 10 } },
    ...allTotals.map((h) => ({ v: h, s: { ...tot, size: 10, numFmt: '\\(General\\)' } })),
    { v: sum(allTotals), s: { ...tot, size: 10, numFmt: '\\(General\\)' } },
  ])

  const last = String.fromCharCode(64 + ncol)
  return buildXlsx([
    {
      name: `シフト表 ${dayKeys[0].slice(5).replace('-', '月')}日〜`,
      rows,
      heights,
      cols: [12, ...dayKeys.map(() => 11), 14],
      merges: [`A1:${last}1`, `C2:${last}2`],
      freeze: { rows: 3, cols: 1 },
    },
  ])
}

/** 月の勤務時間（給与計算用）＋ シフト一覧 */
export function monthWorkbook({ year, month, staff, shifts, withPositions, breaks = DEFAULT_BREAKS }) {
  BREAKS = breaks
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const prefix = `${year}-${String(month).padStart(2, '0')}-`
  const dayKeys = Array.from({ length: days }, (_, i) => prefix + String(i + 1).padStart(2, '0'))
  const inMonth = shifts.filter((s) => s.date.startsWith(prefix))
  const kindLabel = (k) => (k === 'employee' ? '社員' : 'アルバイト')
  const hdr = { ...base, bold: true, fill: 'F2F2F2', wrap: true }
  const hNum = { ...base } // 標準の表示（7.5 / 8）

  // シート1：勤務時間（スタッフ × 日）
  const rows = []
  rows.push([{ v: `${year}年${month}月 勤務時間`, s: { bold: true, size: 14 } }])
  rows.push([
    { v: '管理番号', s: hdr },
    { v: '名前', s: hdr },
    { v: '区分', s: hdr },
    ...dayKeys.map((k) => {
      const d = dateOf(k)
      const dow = d.getUTCDay()
      const hol = holidayName(k)
      return { v: `${d.getUTCDate()}\n${WD[dow]}`, s: { ...hdr, color: hol || dow === 0 ? RED : dow === 6 ? BLUE : undefined } }
    }),
    { v: '合計\n(実働)', s: hdr },
    { v: '出勤\n日数', s: hdr },
  ])
  for (const st of staff) {
    const mine = inMonth.filter((s) => s.staffId === st.id)
    const perDay = dayKeys.map((k) => mine.filter((s) => s.date === k).reduce((n, s) => n + shiftHours(s), 0))
    rows.push([
      { v: st.loginId, s: base },
      { v: st.name, s: { ...base, align: 'left' } },
      { v: kindLabel(st.kind), s: { ...base, size: 9 } },
      ...perDay.map((h) => ({ v: h || null, s: hNum })),
      { v: perDay.reduce((a, b) => a + b, 0), s: { ...hNum, bold: true, fill: 'FFF7E0' } },
      { v: perDay.filter((h) => h > 0).length, s: { ...base, bold: true, fill: 'FFF7E0' } },
    ])
  }
  const dayTotals = dayKeys.map((k) => inMonth.filter((s) => s.date === k).reduce((n, s) => n + shiftHours(s), 0))
  rows.push([
    { v: '', s: { ...base, top: 'medium' } },
    { v: '合計', s: { ...base, bold: true, top: 'medium' } },
    { v: '', s: { ...base, top: 'medium' } },
    ...dayTotals.map((h) => ({ v: h || null, s: { ...hNum, top: 'medium' } })),
    { v: dayTotals.reduce((a, b) => a + b, 0), s: { ...hNum, bold: true, top: 'medium', fill: 'FFF7E0' } },
    { v: '', s: { ...base, top: 'medium' } },
  ])

  // シート2：シフト一覧（並べ替え・集計用）
  const order = new Map(staff.map((s, i) => [s.id, i]))
  const byId = new Map(staff.map((s) => [s.id, s]))
  const list = inMonth
    .filter((s) => byId.has(s.staffId))
    .sort((a, b) => a.date.localeCompare(b.date) || order.get(a.staffId) - order.get(b.staffId) || a.start.localeCompare(b.start))
  const lh = { ...base, bold: true, fill: 'F2F2F2' }
  const listRows = [
    [
      { v: '日付', s: lh },
      { v: '曜日', s: lh },
      { v: '管理番号', s: lh },
      { v: '名前', s: lh },
      { v: '区分', s: lh },
      { v: '開始', s: lh },
      { v: '終了', s: lh },
      { v: '拘束(時間)', s: lh },
      { v: '休憩(分)', s: lh },
      { v: '実働(時間)', s: lh },
      ...(withPositions ? [{ v: 'ポジション', s: lh }] : []),
      { v: '担当', s: lh },
    ],
    ...list.map((s) => {
      const st = byId.get(s.staffId)
      const d = dateOf(s.date)
      const hol = holidayName(s.date)
      return [
        { v: s.date.replace(/-/g, '/'), s: base },
        { v: WD[d.getUTCDay()] + (hol ? '・祝' : ''), s: base },
        { v: st.loginId, s: base },
        { v: st.name, s: { ...base, align: 'left' } },
        { v: kindLabel(st.kind), s: base },
        { v: s.start, s: base },
        { v: s.end, s: base },
        { v: spanMinutes(s) / 60, s: hNum },
        { v: breakMinutes(spanMinutes(s), BREAKS), s: hNum },
        { v: shiftHours(s), s: hNum },
        ...(withPositions ? [{ v: posLabel.get(s.position) ?? '', s: base }] : []),
        { v: (s.duties ?? []).map((id) => DUTIES.find((x) => x.id === id)?.label ?? id).join('・'), s: base },
      ]
    }),
  ]

  return buildXlsx([
    {
      name: '勤務時間',
      rows,
      heights: { 0: 24, 1: 30 },
      cols: [9, 12, 9, ...dayKeys.map(() => 4.6), 8, 6],
      freeze: { rows: 2, cols: 3 },
      landscape: true,
    },
    {
      name: 'シフト一覧',
      rows: listRows,
      cols: [12, 7, 9, 12, 10, 7, 7, 9, 8, 9, ...(withPositions ? [11] : []), 16],
      freeze: { rows: 1 },
    },
  ])
}
