// シフトの自動提案・配置チェック・公平性分析（サーバーと画面の両方から使う。外部サービス不要）
import { POSITIONS } from './positions.js'
import { isBusyDay } from './holidays.js'
import { DEFAULT_BREAKS, netHours } from './hours.js'
import { learnPatterns } from './patterns.js'

const SLOT = 30 // 分単位の刻み
const posLabel = (id) => POSITIONS.find((p) => p.id === id)?.label ?? id
const posShort = (id) => POSITIONS.find((p) => p.id === id)?.short ?? id

/** 初期設定（管理者画面から変更できる） */
export const DEFAULT_SETTINGS = {
  open: '06:30',
  close: '21:30',
  // 時間帯ごとの必要人数（weekday: 平日 / busy: 土日祝）。peak: 忙しい時間帯
  bands: [
    {
      id: 'morning',
      label: '朝',
      start: '06:30',
      end: '11:00',
      peak: false,
      weekday: { kitchen: 1, drink: 1, hall: 1, back: 1 },
      busy: { kitchen: 1, drink: 1, hall: 2, back: 1 },
    },
    {
      id: 'noon',
      label: '昼',
      start: '11:00',
      end: '17:00',
      peak: false,
      weekday: { kitchen: 2, drink: 1, hall: 2, back: 1 },
      busy: { kitchen: 2, drink: 2, hall: 3, back: 1 },
    },
    {
      id: 'night',
      label: '夜',
      start: '17:00',
      end: '21:30',
      peak: false,
      weekday: { kitchen: 1, drink: 1, hall: 1, back: 1 },
      busy: { kitchen: 2, drink: 1, hall: 2, back: 1 },
    },
  ],
  // ピーク時間帯：この時間だけ必要人数を上乗せし、評価の高い人を優先する
  // days: all（毎日）/ weekday（平日だけ）/ busy（土日祝だけ）
  peaks: [
    { id: 'morning-peak', label: 'モーニング', start: '07:30', end: '10:00', days: 'all', extra: { kitchen: 0, drink: 1, hall: 1, back: 0 } },
    { id: 'lunch-peak', label: 'ランチ', start: '11:30', end: '13:30', days: 'all', extra: { kitchen: 1, drink: 1, hall: 1, back: 0 } },
  ],
  minSkill: 5, // このスキル以上なら、そのポジションを一人で任せられる（一人前）
  veteranSkill: 8, // このスキル以上はベテラン
  traineeMinSkill: 3, // 新人（minSkill 未満）でもこれ以上なら、ベテランと一緒の時間に入れる
  includeNoRequest: false, // 希望を出していないアルバイトも候補にする（社員は常に候補）
  // 過去のシフトから学習したパターン（いつもの曜日・時間）を提案に使う
  usePatterns: true,
  patternWeeks: 12, // 何週さかのぼって学習するか
  // スキルをまだ付けていない人は、全ポジション「一人前」として候補にする
  unskilledAsCapable: true,
  // 休憩：hours 時間以上の勤務は minutes 分を引く（実働時間の計算に使う）
  breaks: DEFAULT_BREAKS,
  maxWeeklyHours: 40,
  minShiftHours: 3,
  maxShiftHours: 8,
}

export const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
export const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const fmtH = (m) => String(Math.round((m / 60) * 10) / 10)
const fmtT = (t) => fmtH(toMin(t))
const shiftMin = (s) => {
  let m = toMin(s.end) - toMin(s.start)
  if (m <= 0) m += 1440
  return m
}

/** 設定の欠けている項目を初期値で補う */
export function normalizeSettings(s) {
  const d = DEFAULT_SETTINGS
  const out = { ...d, ...(s ?? {}) }
  out.bands = (s?.bands?.length ? s.bands : d.bands).map((b) => ({
    ...b,
    peak: Boolean(b.peak),
    weekday: Object.fromEntries(POSITIONS.map((p) => [p.id, Number(b.weekday?.[p.id] ?? 0)])),
    busy: Object.fromEntries(POSITIONS.map((p) => [p.id, Number(b.busy?.[p.id] ?? 0)])),
  }))
  out.peaks = (Array.isArray(s?.peaks) ? s.peaks : d.peaks).map((pk, i) => ({
    id: pk.id ?? `peak${i}`,
    label: pk.label ?? 'ピーク',
    start: pk.start,
    end: pk.end,
    days: ['all', 'weekday', 'busy'].includes(pk.days) ? pk.days : 'all',
    extra: Object.fromEntries(POSITIONS.map((p) => [p.id, Number(pk.extra?.[p.id] ?? 0)])),
  }))
  return out
}

const peakActive = (pk, busy) => pk.days === 'all' || (pk.days === 'busy' ? busy : !busy)

/** 1日の枠（30分刻み）ごとの必要人数・ピークかどうか・時間帯 */
function needGrid(settings, date) {
  return needGridFor(settings, isBusyDay(date))
}

/** 平日（busy=false）／土日祝（busy=true）の必要人数（30分刻み） */
function needGridFor(settings, busy) {
  const open = toMin(settings.open)
  const n = Math.max(0, Math.ceil((toMin(settings.close) - open) / SLOT))
  const need = Object.fromEntries(POSITIONS.map((p) => [p.id, new Array(n).fill(0)]))
  const peak = new Array(n).fill(false)
  const inPeak = new Array(n).fill(false) // ピーク時間帯（設定のピーク）の中か
  const band = new Array(n).fill(null)
  for (const b of settings.bands) {
    const counts = busy ? b.busy : b.weekday
    for (let i = 0; i < n; i++) {
      const t = open + i * SLOT
      if (t >= toMin(b.start) && t < toMin(b.end)) {
        for (const p of POSITIONS) need[p.id][i] = Math.max(need[p.id][i], counts[p.id] ?? 0)
        if (b.peak) peak[i] = true
        band[i] = band[i] ?? b.label
      }
    }
  }
  // ピーク時間帯の上乗せ
  for (const pk of settings.peaks ?? []) {
    if (!peakActive(pk, busy)) continue
    for (let i = 0; i < n; i++) {
      const t = open + i * SLOT
      if (t >= toMin(pk.start) && t < toMin(pk.end)) {
        for (const p of POSITIONS) need[p.id][i] += pk.extra[p.id] ?? 0
        peak[i] = true
        inPeak[i] = true
        band[i] = `${pk.label}ピーク`
      }
    }
  }
  return { need, n, open, peak, inPeak, band, busy }
}

/** 設定画面のグラフ用：時刻ごとの必要人数 */
export function needTimeline(rawSettings, busy) {
  const settings = normalizeSettings(rawSettings)
  const g = needGridFor(settings, busy)
  return {
    times: Array.from({ length: g.n }, (_, i) => fromMin(g.open + i * SLOT)),
    need: g.need,
    peak: g.peak,
    peaks: settings.peaks
      .filter((pk) => peakActive(pk, busy))
      .map((pk) => ({ label: pk.label, a: slotRange(pk.start, pk.end, g.open, g.n)[0], b: slotRange(pk.start, pk.end, g.open, g.n)[1] })),
  }
}

const slotRange = (start, end, open, n) => {
  let a = Math.floor((toMin(start) - open) / SLOT)
  let e = toMin(end)
  if (e <= toMin(start)) e += 24 * 60
  let b = Math.ceil((e - open) / SLOT)
  a = Math.max(0, a)
  b = Math.min(n, b)
  return [a, b]
}

/** いつもの時間からはみ出している長さ（スロット数） */
function outside(a, b, hs) {
  if (!hs) return 0
  return Math.max(0, hs[0] - a) + Math.max(0, b - hs[1])
}

/** 2つの時間の重なり具合（0〜1） */
function similarity(a, b, hs) {
  if (!hs) return 0
  const inter = Math.max(0, Math.min(b, hs[1]) - Math.max(a, hs[0]))
  const union = Math.max(b, hs[1]) - Math.min(a, hs[0])
  return union > 0 ? inter / union : 0
}

const skillOf = (staff, pos) => staff?.skills?.[pos] ?? 0

/** スキルをまだ付けていない人を、全ポジション「一人前」として扱う（設定で切り替え） */
function withAssumedSkills(list, settings) {
  if (!settings.unskilledAsCapable) return list
  return list.map((s) =>
    s.skills && Object.values(s.skills).some((v) => v > 0)
      ? s
      : { ...s, skills: Object.fromEntries(POSITIONS.map((p) => [p.id, settings.minSkill])), assumedSkills: true },
  )
}
const WDJ = ['日', '月', '火', '水', '木', '金', '土']
const dowOfKey = (k) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
const isVeteran = (staff, settings) => POSITIONS.some((p) => skillOf(staff, p.id) >= settings.veteranSkill)
const capableList = (staff, settings) => POSITIONS.filter((p) => skillOf(staff, p.id) >= settings.minSkill).map((p) => p.id)

const emptyGrid = (n) => Object.fromEntries(POSITIONS.map((p) => [p.id, new Array(n).fill(0)]))

/**
 * シフトにポジションを割り当てて、時間ごとの配置人数を数える
 * （ポジション未指定のシフトは、その人ができて一番足りないポジションに数える）
 */
function countGrid(dayShifts, staffById, settings, grid) {
  const { need, n, open } = grid
  const have = emptyGrid(n)
  const vet = emptyGrid(n) // ポジションごとのベテラン数
  const anyVet = new Array(n).fill(0)
  const roles = new Map()
  const add = (s, pos) => {
    const st = staffById.get(s.staffId)
    const [a, b] = slotRange(s.start, s.end, open, n)
    for (let i = a; i < b; i++) {
      have[pos][i]++
      if (skillOf(st, pos) >= settings.veteranSkill) vet[pos][i]++
      if (isVeteran(st, settings)) anyVet[i]++
    }
    roles.set(s.id, pos)
  }
  for (const s of dayShifts) if (s.position) add(s, s.position)
  for (const s of dayShifts) {
    if (s.position) continue
    const st = staffById.get(s.staffId)
    const [a, b] = slotRange(s.start, s.end, open, n)
    let best = null
    let bestVal = -1
    for (const p of POSITIONS) {
      const sk = skillOf(st, p.id)
      if (sk < settings.minSkill) continue
      let def = 0
      for (let i = a; i < b; i++) def += Math.max(0, need[p.id][i] - have[p.id][i])
      const val = def * 10 + sk
      if (val > bestVal) {
        bestVal = val
        best = p.id
      }
    }
    if (best) add(s, best)
  }
  return { have, vet, anyVet, roles }
}

/**
 * 1日の配置チェック（時間帯ごとの 必要人数 / 配置人数）
 * have: その時間帯で最も手薄な時点の人数, max: 最も多い時点の人数
 * shortages: 足りない / overs: 時間帯を通して多すぎる / warnings: ピークにベテランがいない など
 */
export function dayCoverage(date, dayShifts, staffById, rawSettings) {
  const settings = normalizeSettings(rawSettings)
  const grid = needGrid(settings, date)
  const assumed = new Map(withAssumedSkills([...staffById.entries()].map(([id, s]) => ({ ...s, id })), settings).map((s) => [s.id, s]))
  const { have, anyVet, roles } = countGrid(dayShifts, assumed, settings, grid)
  // 行：時間帯（朝・昼・夜）＋ ピーク時間帯
  const rowsDef = [
    ...settings.bands.map((b) => ({ id: b.id, label: b.label, start: b.start, end: b.end, peak: b.peak, isPeak: false, active: true })),
    ...settings.peaks.map((pk) => ({
      id: pk.id,
      label: `${pk.label}ピーク`,
      start: pk.start,
      end: pk.end,
      peak: true,
      isPeak: true,
      active: peakActive(pk, grid.busy),
    })),
  ]
  const bands = rowsDef.map((r) => {
    const [a, z] = slotRange(r.start, r.end, grid.open, grid.n)
    // 時間帯の行はピーク以外の時間で比べる（ピークの過不足はピークの行で見る。二重に数えない）
    let slots = Array.from({ length: Math.max(0, z - a) }, (_, k) => a + k)
    if (!r.isPeak) {
      const off = slots.filter((i) => !grid.inPeak[i])
      if (off.length) slots = off
    }
    const row = { id: r.id, label: r.label, start: r.start, end: r.end, peak: r.peak, isPeak: r.isPeak, active: r.active, need: {}, have: {}, max: {}, veteran: 0 }
    for (const p of POSITIONS) {
      // 一番足りない時点（なければ一番余裕のない時点）で比べる
      let worst = -Infinity
      let wNeed = 0
      let wHave = 0
      let max = 0
      for (const i of slots) {
        const gap = grid.need[p.id][i] - have[p.id][i]
        if (gap > worst) {
          worst = gap
          wNeed = grid.need[p.id][i]
          wHave = have[p.id][i]
        }
        max = Math.max(max, have[p.id][i])
      }
      row.need[p.id] = wNeed
      row.have[p.id] = wHave
      row.max[p.id] = max
    }
    let v = Infinity
    for (const i of slots) v = Math.min(v, anyVet[i])
    row.veteran = v === Infinity ? 0 : v
    return row
  })
  const shortages = []
  const overs = []
  const warnings = []
  for (const b of bands) {
    if (!b.active) continue
    for (const p of POSITIONS) {
      if (b.have[p.id] < b.need[p.id]) shortages.push({ band: b.label, position: p.id, lack: b.need[p.id] - b.have[p.id] })
      else if (!b.isPeak && b.have[p.id] > b.need[p.id]) overs.push({ band: b.label, position: p.id, extra: b.have[p.id] - b.need[p.id] })
    }
    const total = POSITIONS.reduce((s, p) => s + b.max[p.id], 0)
    if (total > 0 && b.veteran === 0) warnings.push(`${b.label}${b.peak && !b.isPeak ? '（ピーク）' : ''}にベテランがいない時間があります`)
  }
  return { busy: grid.busy, bands, shortages, overs, warnings, roles }
}

// 再現できる乱数（「別の案」を出すため）
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 1週間のシフトを提案する。提案したシフトごとに「配置した理由」を付ける
 *
 * 考え方：
 * - 足りないポジションのうち、任せられる人が少ないもの（埋めにくいもの）から埋める
 * - 足りないポジションは評価の高い人を優先。ピークの時間帯は評価をより重く見る
 * - 複数業務ができる人は、専門の人で足りるときは温存して、人手が一番足りない所に回す
 * - 新人は、同じポジションのベテランがいる時間帯にだけ入れる。ベテランがいない時間帯はベテランを優先
 * - 週の時間・土日祝・ピークが特定の人に偏らないようにする
 * - 土日祝は必要人数が多く、人手が足りないときも先に埋める
 * - 本人の希望（出勤できる時間）の範囲内だけで組む。斜線（休み）の日は入れない
 */
export function proposeWeek({
  dayKeys,
  staff: rawStaff,
  requests,
  existing,
  marks = [],
  history = [],
  settings: raw,
  mode = 'fill',
  seed = 1,
}) {
  const settings = normalizeSettings(raw)
  const staff = withAssumedSkills(rawStaff, settings)
  // 過去のシフトから学習したパターン（いつもの曜日・時間）
  const patterns = settings.usePatterns ? learnPatterns({ shifts: history, before: dayKeys[0], weeks: settings.patternWeeks }) : new Map()
  const rand = rng(seed)
  const staffById = new Map(staff.map((s) => [s.id, s]))
  const kept = mode === 'fill' ? existing.filter((s) => dayKeys.includes(s.date)) : []

  // 公平性のための集計（今週）
  const weekMin = new Map()
  const busyCount = new Map()
  const peakMin = new Map()
  const inc = (m, id, v) => m.set(id, (m.get(id) ?? 0) + v)
  const gridCache = new Map(dayKeys.map((d) => [d, needGrid(settings, d)]))
  const peakMinutesOf = (date, a, len) => {
    const g = gridCache.get(date)
    let c = 0
    for (let i = a; i < a + len; i++) if (g.peak[i]) c += SLOT
    return c
  }
  for (const s of kept) {
    inc(weekMin, s.staffId, shiftMin(s))
    const g = gridCache.get(s.date)
    if (g.busy) inc(busyCount, s.staffId, 1)
    const [a, b] = slotRange(s.start, s.end, g.open, g.n)
    inc(peakMin, s.staffId, peakMinutesOf(s.date, a, b - a))
  }
  const maxWeek = settings.maxWeeklyHours * 60
  const minLen = Math.round((settings.minShiftHours * 60) / SLOT)
  const maxLen = Math.round((settings.maxShiftHours * 60) / SLOT)
  const avgOf = (m) => {
    const vals = staff.map((s) => m.get(s.id) ?? 0)
    return vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length)
  }

  const proposed = []
  const notes = []

  // 人が多く必要な日（土日祝など）から
  const totalNeed = (d) => {
    const g = gridCache.get(d)
    return POSITIONS.reduce((sum, p) => sum + g.need[p.id].reduce((a, b) => a + b, 0), 0)
  }
  const order = [...dayKeys].sort((a, b) => totalNeed(b) - totalNeed(a) || a.localeCompare(b))

  // 日ごとの状態
  const days = []
  for (const date of order) {
    const grid = gridCache.get(date)
    const { n, open } = grid
    if (!n) continue
    const keptToday = kept.filter((s) => s.date === date)
    const { have, vet, anyVet } = countGrid(keptToday, staffById, settings, grid)
    const used = new Set(keptToday.map((s) => s.staffId))
    const vetNames = Object.fromEntries(POSITIONS.map((p) => [p.id, new Array(n).fill(null)]))
    for (const s of keptToday) {
      const st = staffById.get(s.staffId)
      const pos = s.position
      if (!pos || skillOf(st, pos) < settings.veteranSkill) continue
      const [a, b] = slotRange(s.start, s.end, open, n)
      for (let i = a; i < b; i++) vetNames[pos][i] = vetNames[pos][i] ?? st
    }

    // 候補者ごとの出勤できる時間帯（スロット）と、その理由
    const avail = new Map()
    for (const st of staff) {
      if (used.has(st.id)) continue
      if (marks.some((m) => m.staffId === st.id && m.date === date)) continue // 斜線（休み）
      const r = requests.find((x) => x.staffId === st.id && x.date === date)
      let ranges = []
      let why = ''
      if (r?.kind === 'unavailable') continue
      // いつものパターン（この曜日によく入っているか）
      const pt = patterns.get(st.id)
      const dp = pt?.dow[dowOfKey(date)]
      const habit = dp && dp.count && dp.start ? { ...dp, weeks: pt.weeks, avgWeekHours: pt.avgWeekHours } : null
      if (r?.kind === 'available') {
        if (r.start && r.end) ranges.push(slotRange(r.start, r.end, open, n))
        if (r.start2 && r.end2) ranges.push(slotRange(r.start2, r.end2, open, n))
        why = `本人の希望（${[
          [r.start, r.end],
          [r.start2, r.end2],
        ]
          .filter((x) => x[0] && x[1])
          .map(([a, b]) => `${fmtT(a)}-${fmtT(b)}`)
          .join(' / ')}）の範囲内`
      } else if (habit && habit.freq >= 0.25) {
        // 希望はないが、いつもこの曜日に入っている → いつもの時間の前後1時間まで候補
        const [a, b] = slotRange(habit.start, habit.end, open, n)
        ranges = [[Math.max(0, a - 2), Math.min(n, b + 2)]]
        why = `希望は未提出。いつも${WDJ[dowOfKey(date)]}曜に入っているため候補にした`
      } else if (st.kind === 'employee') {
        ranges = [[0, n]]
        why = '社員（希望の提出なし・終日候補）'
      } else if (settings.includeNoRequest) {
        ranges = [[0, n]]
        why = '希望は未提出（「希望なしも候補にする」設定）'
      }
      ranges = ranges.filter(([a, b]) => b > a)
      if (ranges.length)
        avail.set(st.id, {
          ranges,
          requested: r?.kind === 'available',
          why,
          habit,
          habitSlots: habit ? slotRange(habit.start, habit.end, open, n) : null,
        })
    }
    days.push({ date, grid, have, vet, anyVet, vetNames, used, avail, blocked: new Set(), done: false })
  }

  /** その日の一番埋めにくいポジションに1人入れる。入れられなければ false */
  const step = (day) => {
    const { date, grid, have, vet, anyVet, vetNames, used, avail, blocked } = day
    const { n, open, need, peak, band } = grid
    const deficit = (pos, i) => need[pos][i] - have[pos][i]
    const shortPositionsToday = POSITIONS.filter((p) => need[p.id].some((v, i) => v - have[p.id][i] > 0)).map((p) => p.id)

    for (;;) {
      // まだ足りないポジションのうち、任せられる人が一番少ないもの（埋めにくいもの）から
      let target = null
      for (const p of POSITIONS) {
        if (blocked.has(p.id)) continue
        const slots = []
        for (let i = 0; i < n; i++) if (deficit(p.id, i) > 0) slots.push(i)
        if (!slots.length) continue
        const cands = [...avail.entries()].filter(([id, av]) => {
          if (used.has(id)) return false
          const sk = skillOf(staffById.get(id), p.id)
          if (sk < settings.traineeMinSkill) return false
          return av.ranges.some(
            ([a, b]) =>
              (weekMin.get(id) ?? 0) + Math.min(minLen, b - a) * SLOT <= maxWeek && slots.some((i) => i >= a && i < b),
          )
        })
        if (!cands.length) {
          blocked.add(p.id)
          continue
        }
        const qualified = cands.filter(([id]) => skillOf(staffById.get(id), p.id) >= settings.minSkill).length
        // 一人前の候補が少ないポジションから
        if (!target || qualified < target.qualified || (qualified === target.qualified && cands.length < target.cands.length))
          target = { pos: p.id, cands, qualified }
      }
      if (!target) return false

      const pos = target.pos
      const avgWeek = avgOf(weekMin)
      const avgBusy = avgOf(busyCount)
      const avgPeak = avgOf(peakMin)

      // 候補者ごとに、足りない時間を一番多く埋められる勤務時間を探して点数をつける
      let best = null
      const candBest = new Map() // 次点の表示用
      for (const [id, av] of target.cands) {
        const st = staffById.get(id)
        const sk = skillOf(st, pos)
        const trainee = sk < settings.minSkill
        const veteran = sk >= settings.veteranSkill
        const versatile = capableList(st, settings)
        // 他にも足りないポジションができる人は、専門の人がいるなら温存する
        const otherShort = versatile.filter((x) => x !== pos && shortPositionsToday.includes(x)).length
        const usedMin = weekMin.get(id) ?? 0
        for (const [ra, rb] of av.ranges) {
          const rlen = rb - ra
          const lo = Math.min(minLen, rlen)
          const hi = Math.min(maxLen, rlen)
          for (let len = lo; len <= hi; len++) {
            if (usedMin + len * SLOT > maxWeek) break
            for (let a = ra; a + len <= rb; a++) {
              // 新人は、同じポジションのベテランがいる時間だけ
              if (trainee) {
                let ok = true
                for (let i = a; i < a + len; i++) if (!vet[pos][i]) ok = false
                if (!ok) continue
              }
              let cover = 0
              let peakCover = 0
              let noVet = 0
              for (let i = a; i < a + len; i++) {
                if (deficit(pos, i) > 0) {
                  cover++
                  if (peak[i]) peakCover++
                }
                if (!anyVet[i]) noVet++
              }
              if (!cover) continue
              const skillW = trainee ? 0.5 : 1 + (sk / 10) * (peakCover ? 1.8 : 1) // ピークは評価を重く
              const score =
                cover * skillW +
                len * 0.05 - // ある程度まとまった時間にする
                (len - cover) * 0.12 + // 人が足りている時間まで入れて過剰にならないように
                (veteran && noVet ? Math.min(noVet, 6) * 0.35 : 0) + // ベテランがいない時間を補う
                (trainee ? 0.8 : 0) + // 新人にも経験の機会を
                (av.requested ? 1.5 : 0) + // 希望を出した人を優先
                (av.habit ? av.habit.freq * 2.5 + similarity(a, a + len, av.habitSlots) * 4 - outside(a, a + len, av.habitSlots) * 0.2 : 0) - // いつものパターン（曜日・時間）に近いほど優先
                (av.habit && (usedMin + len * SLOT) / 60 > av.habit.avgWeekHours * 1.25 + 2 ? 2 : 0) - // いつもの週の時間を大きく超えない
                otherShort * 0.6 - // 複数業務できる人は不足の多い所のために温存
                (usedMin / maxWeek) * 3 - // 週の時間が多い人は控えめに
                (grid.busy ? Math.max(0, (busyCount.get(id) ?? 0) - avgBusy) * 1.2 : 0) - // 土日祝が多い人は控えめに
                (peakCover ? Math.max(0, ((peakMin.get(id) ?? 0) - avgPeak) / 60) * 0.25 : 0) + // ピークが多い人は控えめに
                rand() * 0.3 // 同点の時のばらつき（別の案用）
              const cand = { id, a, len, score, cover, peakCover, noVet, sk, trainee, veteran, versatile, otherShort }
              if (!candBest.has(id) || score > candBest.get(id).score) candBest.set(id, cand)
              if (!best || score > best.score) best = cand
            }
          }
        }
      }
      if (!best) {
        blocked.add(pos)
        continue
      }

      // ---- 配置した理由 ----
      const st = staffById.get(best.id)
      const coveredBands = [...new Set(Array.from({ length: best.len }, (_, k) => best.a + k).filter((i) => deficit(pos, i) > 0).map((i) => band[i]).filter(Boolean))]
      const maxLack = Math.max(...Array.from({ length: best.len }, (_, k) => deficit(pos, best.a + k)))
      const ranking = [...target.cands].map(([id]) => skillOf(staffById.get(id), pos)).sort((x, y) => y - x)
      const rank = ranking.indexOf(best.sk) + 1
      const reasons = []
      reasons.push(
        `${grid.busy ? '土日祝の' : ''}${coveredBands.join('・')}に${posLabel(pos)}が${maxLack}人足りなかった`,
      )
      if (best.trainee) {
        const v = vetNames[pos][best.a]
        reasons.push(
          `新人（${posLabel(pos)}評価${best.sk}）。${v ? `${v.name}（${posShort(pos)}${skillOf(v, pos)}）` : 'ベテラン'}と同じ時間なので経験を積める`,
        )
      } else {
        reasons.push(`${posLabel(pos)}評価${best.sk}（候補${ranking.length}人中${rank}位）`)
      }
      // 評価がもっと高い人がいたのに選ばなかった理由
      const top = [...candBest.values()].filter((c) => c.id !== best.id && c.sk > best.sk).sort((x, y) => y.sk - x.sk)[0]
      if (top && !best.trainee) {
        const ts = staffById.get(top.id)
        const why = []
        const topWk = weekMin.get(top.id) ?? 0
        const bestWk = weekMin.get(best.id) ?? 0
        if (topWk - bestWk >= 120) why.push(`${ts.name}さんは今週すでに${fmtH(topWk)}時間入っている`)
        if (grid.busy && (busyCount.get(top.id) ?? 0) > (busyCount.get(best.id) ?? 0))
          why.push(`${ts.name}さんは土日祝がすでに${busyCount.get(top.id)}回`)
        if (top.otherShort > best.otherShort) why.push(`${ts.name}さんは人手の足りない他のポジションにも必要`)
        if (top.cover < best.cover) why.push(`${ts.name}さんの出勤できる時間では足りない時間を埋めきれない`)
        if (avail.get(best.id).requested && !avail.get(top.id).requested) why.push(`${st.name}さんは希望を出している`)
        if ((peakMin.get(top.id) ?? 0) - (peakMin.get(best.id) ?? 0) >= 120 && best.peakCover)
          why.push(`${ts.name}さんはピークにすでに多く入っている`)
        reasons.push(
          `評価が上の${ts.name}さん（${posShort(pos)}${top.sk}）ではなく選んだ理由：${why.length ? why.join('、') : '勤務時間や土日祝の回数のバランス'}`,
        )
      }
      if (best.peakCover && !best.trainee) reasons.push('ピークの時間帯なので、評価の高い人を優先')
      if (best.veteran && best.noVet) reasons.push(`ベテラン（評価${settings.veteranSkill}以上）がいない時間を補強`)
      if (best.versatile.length >= 2)
        reasons.push(
          `${best.versatile.map(posShort).join('・')}ができる人。${best.otherShort ? '' : '他のポジションは足りているので'}${posLabel(pos)}に配置`,
        )
      reasons.push(avail.get(best.id).why)
      const hb = avail.get(best.id).habit
      if (hb)
        reasons.push(
          `いつものパターン：${WDJ[dowOfKey(date)]}曜は ${hb.label}（過去${hb.weeks}週で${hb.count}回）、週${fmtH(hb.avgWeekHours * 60)}時間くらい`,
        )
      if (st.assumedSkills) reasons.push('スキルが未設定のため、全ポジション一人前として扱った（スタッフ画面で設定できます）')
      const wk = weekMin.get(best.id) ?? 0
      reasons.push(`今週の勤務は配置前${fmtH(wk)}時間（全体の平均${fmtH(avgWeek)}時間）`)
      if (grid.busy) reasons.push(`土日祝の勤務は今週${(busyCount.get(best.id) ?? 0) + 1}回目（平均${Math.round(avgBusy * 10) / 10}回）`)
      const runner = [...candBest.values()].filter((c) => c.id !== best.id).sort((x, y) => y.score - x.score)[0]
      if (runner) {
        const rs = staffById.get(runner.id)
        reasons.push(`次点：${rs.name}（${posShort(pos)}${runner.sk}）`)
      }

      const start = open + best.a * SLOT
      const end = start + best.len * SLOT
      proposed.push({
        staffId: best.id,
        date,
        start: fromMin(start),
        end: fromMin(end),
        position: pos,
        reasons,
      })
      for (let i = best.a; i < best.a + best.len; i++) {
        have[pos][i]++
        if (best.sk >= settings.veteranSkill) {
          vet[pos][i]++
          vetNames[pos][i] = vetNames[pos][i] ?? st
        }
        if (isVeteran(st, settings)) anyVet[i]++
      }
      used.add(best.id)
      inc(weekMin, best.id, best.len * SLOT)
      if (grid.busy) inc(busyCount, best.id, 1)
      inc(peakMin, best.id, peakMinutesOf(date, best.a, best.len))
      return true
    }
  }

  // 全日を順番に1人ずつ埋める（週の後半が人不足にならないように）。土日祝は1回に2人ずつ
  for (let round = 0; round < 100; round++) {
    let progress = false
    for (const day of days) {
      const turns = day.grid.busy ? 2 : 1
      for (let t = 0; t < turns && !day.done; t++) {
        if (step(day)) progress = true
        else day.done = true
      }
    }
    if (!progress) break
  }

  // 提案後の配置チェック
  const all = [...kept, ...proposed.map((s, i) => ({ ...s, id: `p${i}` }))]
  const coverage = Object.fromEntries(
    dayKeys.map((d) => [d, dayCoverage(d, all.filter((s) => s.date === d), staffById, settings)]),
  )
  const noSkill = staff.filter((s) => !POSITIONS.some((p) => skillOf(s, p.id) >= settings.traineeMinSkill))
  if (noSkill.length)
    notes.push(`どのポジションも評価${settings.traineeMinSkill}未満の人は候補にしていません：${noSkill.map((s) => s.name).join('、')}`)
  return { shifts: proposed, coverage, notes, settings }
}

/**
 * 過去の実績から、時間帯ごとの必要人数を学習して提案する
 * 時間帯（朝・昼・夜）と ピーク時間帯 ごとに、平日・土日祝それぞれ「実際に何人いたか」の平均を出し、
 * 今の設定のポジションの比率で キッチン・ドリンク・ホール・裏 に配分する（裏は今の人数を下回らない）
 * @returns {{ settings: object, actual: { weekday: {times: string[], avg: number[]}, busy: {...} }, days: { weekday: number, busy: number } } | null}
 */
export function learnStaffing({ history, settings: raw }) {
  const settings = normalizeSettings(raw)
  const open = toMin(settings.open)
  const n = Math.max(0, Math.ceil((toMin(settings.close) - open) / SLOT))
  const dates = [...new Set(history.map((s) => s.date))]
  if (!dates.length || !n) return null
  const sums = { weekday: new Array(n).fill(0), busy: new Array(n).fill(0) }
  const days = { weekday: 0, busy: 0 }
  for (const d of dates) {
    const kind = isBusyDay(d) ? 'busy' : 'weekday'
    days[kind]++
    for (const s of history.filter((x) => x.date === d)) {
      const [a, b] = slotRange(s.start, s.end, open, n)
      for (let i = a; i < b; i++) sums[kind][i]++
    }
  }
  const avg = Object.fromEntries(
    Object.entries(sums).map(([k, arr]) => [k, arr.map((v) => (days[k] ? v / days[k] : 0))]),
  )
  const times = Array.from({ length: n }, (_, i) => fromMin(open + i * SLOT))
  // 時間帯ごとの「実際の人数」：その時間帯の中央値（ピーク時間帯を除いた時間）
  const median = (arr) => {
    const a = [...arr].sort((x, y) => x - y)
    return a.length ? a[Math.floor(a.length / 2)] : 0
  }
  const inPeak = (kind, i) =>
    settings.peaks.some((pk) => peakActive(pk, kind === 'busy') && open + i * SLOT >= toMin(pk.start) && open + i * SLOT < toMin(pk.end))
  const split = (total, ratio, minBack) => {
    const sum = POSITIONS.reduce((x, p) => x + (ratio[p.id] ?? 0), 0) || 1
    const out = {}
    let left = Math.round(total)
    const back = Math.min(left, minBack)
    out.back = back
    left -= back
    const others = POSITIONS.filter((p) => p.id !== 'back')
    const oSum = others.reduce((x, p) => x + (ratio[p.id] ?? 0), 0) || 1
    let given = 0
    others.forEach((p, k) => {
      const v = k === others.length - 1 ? left - given : Math.round((left * (ratio[p.id] ?? 0)) / oSum)
      out[p.id] = Math.max(0, v)
      given += out[p.id]
    })
    void sum
    return out
  }
  const bands = settings.bands.map((b) => {
    const nb = { ...b }
    for (const kind of ['weekday', 'busy']) {
      const [a, z] = slotRange(b.start, b.end, open, n)
      const slots = Array.from({ length: Math.max(0, z - a) }, (_, k) => a + k)
      const off = slots.filter((i) => !inPeak(kind, i))
      const total = median((off.length ? off : slots).map((i) => avg[kind][i]))
      nb[kind] = split(total, b[kind], Math.min(b[kind].back ?? 0, Math.round(total)))
    }
    return nb
  })
  // ピーク時間帯：ピーク中の人数 − 時間帯の人数 を上乗せ分にする
  const peaks = settings.peaks.map((pk) => {
    const kind = pk.days === 'busy' ? 'busy' : 'weekday'
    const [a, z] = slotRange(pk.start, pk.end, open, n)
    const slots = Array.from({ length: Math.max(0, z - a) }, (_, k) => a + k)
    const peakTotal = median(slots.map((i) => avg[kind][i]))
    const band = bands.find((b) => toMin(pk.start) >= toMin(b.start) && toMin(pk.start) < toMin(b.end))
    const baseTotal = band ? POSITIONS.reduce((x, p) => x + (band[kind][p.id] ?? 0), 0) : 0
    const extra = Math.max(0, Math.round(peakTotal - baseTotal))
    return { ...pk, extra: split(extra, pk.extra, 0) }
  })
  return { settings: { ...settings, bands, peaks }, actual: { weekday: { times, avg: avg.weekday }, busy: { times, avg: avg.busy } }, days }
}

/**
 * 公平性分析：スタッフごとの勤務の偏りを調べる
 * @returns {{ rows: Array, avg: object }}
 */
export function analyzeFairness({ dayKeys, staff, shifts, requests, settings: raw }) {
  const settings = normalizeSettings(raw)
  const inRange = shifts.filter((s) => dayKeys.includes(s.date))
  const rows = staff.map((st) => {
    const mine = inRange.filter((s) => s.staffId === st.id)
    let minutes = 0
    let busy = 0
    let peak = 0
    const dates = new Set()
    for (const s of mine) {
      minutes += netHours(s, settings.breaks) * 60
      dates.add(s.date)
      const g = needGrid(settings, s.date)
      const [a, b] = slotRange(s.start, s.end, g.open, g.n)
      for (let i = a; i < b; i++) if (g.peak[i]) peak += SLOT
    }
    for (const d of dates) if (isBusyDay(d)) busy++
    const req = requests.filter((r) => r.staffId === st.id && dayKeys.includes(r.date))
    const wanted = req.filter((r) => r.kind === 'available')
    const granted = wanted.filter((r) => dates.has(r.date)).length
    const ng = req.filter((r) => r.kind === 'unavailable' && dates.has(r.date)).length
    const duties = mine.reduce((n, s) => n + (s.duties?.length ?? 0), 0)
    return {
      staffId: st.id,
      name: st.name,
      kind: st.kind,
      hours: minutes / 60,
      days: dates.size,
      busyDays: busy,
      peakHours: peak / 60,
      duties,
      wanted: wanted.length,
      granted,
      againstRequest: ng,
    }
  })
  const working = rows.filter((r) => r.days > 0)
  const mean = (k) => working.reduce((a, r) => a + r[k], 0) / Math.max(1, working.length)
  const avg = { hours: mean('hours'), busyDays: mean('busyDays'), peakHours: mean('peakHours'), duties: mean('duties') }
  const weeks = dayKeys.length / 7
  for (const r of rows) {
    const flags = []
    if (r.days > 0 && r.busyDays >= Math.max(2 * weeks, avg.busyDays * 1.5)) flags.push('土日祝が多い')
    if (r.days > 0 && r.peakHours >= Math.max(4 * weeks, avg.peakHours * 1.5)) flags.push('ピークが多い')
    if (r.days > 0 && r.duties >= Math.max(3 * weeks, avg.duties * 1.8)) flags.push('担当が多い')
    if (r.hours > settings.maxWeeklyHours * weeks) flags.push('上限時間超え')
    if (r.againstRequest) flags.push('「出勤できない」日に入っている')
    if (r.wanted >= 2 && r.granted / r.wanted < 0.4) flags.push('希望があまり通っていない')
    r.flags = flags
  }
  return { rows, avg }
}
