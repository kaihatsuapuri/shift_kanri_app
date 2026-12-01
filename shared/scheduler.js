// シフトの自動提案と配置チェック（サーバーと画面の両方から使う。外部サービス不要）
import { POSITIONS } from './positions.js'
import { isBusyDay } from './holidays.js'

const SLOT = 30 // 分単位の刻み

/** 初期設定（管理者画面から変更できる） */
export const DEFAULT_SETTINGS = {
  open: '06:30',
  close: '21:30',
  // 時間帯ごとの必要人数（weekday: 平日 / busy: 土日祝）
  bands: [
    {
      id: 'morning',
      label: '朝',
      start: '06:30',
      end: '11:00',
      weekday: { kitchen: 1, drink: 1, hall: 1, back: 1 },
      busy: { kitchen: 1, drink: 1, hall: 2, back: 1 },
    },
    {
      id: 'noon',
      label: '昼',
      start: '11:00',
      end: '17:00',
      weekday: { kitchen: 2, drink: 1, hall: 2, back: 1 },
      busy: { kitchen: 2, drink: 2, hall: 3, back: 1 },
    },
    {
      id: 'night',
      label: '夜',
      start: '17:00',
      end: '21:30',
      weekday: { kitchen: 1, drink: 1, hall: 1, back: 1 },
      busy: { kitchen: 2, drink: 1, hall: 2, back: 1 },
    },
  ],
  minSkill: 5, // このスキル以上なら、そのポジションを任せられる
  includeNoRequest: false, // 希望を出していないアルバイトも候補にする（社員は常に候補）
  maxWeeklyHours: 40,
  minShiftHours: 3,
  maxShiftHours: 8,
}

export const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
export const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** 設定の欠けている項目を初期値で補う */
export function normalizeSettings(s) {
  const d = DEFAULT_SETTINGS
  const out = { ...d, ...(s ?? {}) }
  out.bands = (s?.bands?.length ? s.bands : d.bands).map((b) => ({
    ...b,
    weekday: Object.fromEntries(POSITIONS.map((p) => [p.id, Number(b.weekday?.[p.id] ?? 0)])),
    busy: Object.fromEntries(POSITIONS.map((p) => [p.id, Number(b.busy?.[p.id] ?? 0)])),
  }))
  return out
}

/** 1日の枠（30分刻み）ごとの必要人数 */
function needGrid(settings, date) {
  const open = toMin(settings.open)
  const n = Math.max(0, Math.ceil((toMin(settings.close) - open) / SLOT))
  const busy = isBusyDay(date)
  const need = Object.fromEntries(POSITIONS.map((p) => [p.id, new Array(n).fill(0)]))
  for (const b of settings.bands) {
    const counts = busy ? b.busy : b.weekday
    for (let i = 0; i < n; i++) {
      const t = open + i * SLOT
      if (t >= toMin(b.start) && t < toMin(b.end)) for (const p of POSITIONS) need[p.id][i] = Math.max(need[p.id][i], counts[p.id] ?? 0)
    }
  }
  return { need, n, open }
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

const skillOf = (staff, pos) => staff?.skills?.[pos] ?? 0

/**
 * ポジションが決まっていないシフトに、足りないポジションを割り当てる（配置チェック用）
 * 返り値：shift.id → position
 */
function resolveRoles(dayShifts, staffById, settings, grid) {
  const { need, n, open } = grid
  const have = Object.fromEntries(POSITIONS.map((p) => [p.id, new Array(n).fill(0)]))
  const roles = new Map()
  const addCover = (pos, a, b) => {
    for (let i = a; i < b; i++) have[pos][i]++
  }
  for (const s of dayShifts) {
    if (s.position) {
      roles.set(s.id, s.position)
      addCover(s.position, ...slotRange(s.start, s.end, open, n))
    }
  }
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
    if (best) {
      roles.set(s.id, best)
      addCover(best, a, b)
    }
  }
  return { roles, have }
}

/**
 * 1日の配置チェック
 * bands: 時間帯ごとの 必要人数 / 最も手薄な時点の人数
 * shortages: 足りないもの
 */
export function dayCoverage(date, dayShifts, staffById, rawSettings) {
  const settings = normalizeSettings(rawSettings)
  const grid = needGrid(settings, date)
  const { roles, have } = resolveRoles(dayShifts, staffById, settings, grid)
  const busy = isBusyDay(date)
  const bands = settings.bands.map((b) => {
    const [a, z] = slotRange(b.start, b.end, grid.open, grid.n)
    const row = { id: b.id, label: b.label, need: {}, have: {} }
    for (const p of POSITIONS) {
      row.need[p.id] = (busy ? b.busy : b.weekday)[p.id] ?? 0
      let min = Infinity
      for (let i = a; i < z; i++) min = Math.min(min, have[p.id][i])
      row.have[p.id] = min === Infinity ? 0 : min
    }
    return row
  })
  const shortages = []
  for (const b of bands) for (const p of POSITIONS) if (b.have[p.id] < b.need[p.id]) shortages.push({ band: b.label, position: p.id, lack: b.need[p.id] - b.have[p.id] })
  return { busy, bands, shortages, roles }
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
 * 1週間のシフトを提案する
 * @param {object} o
 * @param {string[]} o.dayKeys 7日分の日付
 * @param {Array} o.staff スキル付きのスタッフ一覧
 * @param {Array} o.requests シフト希望
 * @param {Array} o.existing その週にすでに入っているシフト
 * @param {Array} [o.marks] 斜線（休み）のマス
 * @param {'fill'|'replace'} o.mode fill: 今のシフトを残して足りない所を埋める / replace: 作り直す
 */
export function proposeWeek({ dayKeys, staff, requests, existing, marks = [], settings: raw, mode = 'fill', seed = 1 }) {
  const settings = normalizeSettings(raw)
  const rand = rng(seed)
  const staffById = new Map(staff.map((s) => [s.id, s]))
  const kept = mode === 'fill' ? existing.filter((s) => dayKeys.includes(s.date)) : []
  const weekMin = new Map()
  const addWeek = (id, m) => weekMin.set(id, (weekMin.get(id) ?? 0) + m)
  for (const s of kept) {
    let m = toMin(s.end) - toMin(s.start)
    if (m <= 0) m += 1440
    addWeek(s.staffId, m)
  }
  const maxWeek = settings.maxWeeklyHours * 60
  const minLen = Math.round((settings.minShiftHours * 60) / SLOT)
  const maxLen = Math.round((settings.maxShiftHours * 60) / SLOT)

  const proposed = []
  const notes = []

  // 人が多く必要な日（土日祝など）から先に埋める。月曜から順に埋めると週の時間を使い切って週末が足りなくなるため
  const totalNeed = (d) => {
    const g = needGrid(settings, d)
    return POSITIONS.reduce((sum, p) => sum + g.need[p.id].reduce((a, b) => a + b, 0), 0)
  }
  const order = [...dayKeys].sort((a, b) => totalNeed(b) - totalNeed(a) || a.localeCompare(b))

  // 日ごとの状態を作る
  const days = []
  for (const date of order) {
    const grid = needGrid(settings, date)
    const { n, open } = grid
    if (!n) continue
    const keptToday = kept.filter((s) => s.date === date)
    const { have } = resolveRoles(keptToday, staffById, settings, grid)
    const used = new Set(keptToday.map((s) => s.staffId))

    // 候補者ごとの出勤できる時間帯（スロット）
    const avail = new Map()
    for (const st of staff) {
      if (used.has(st.id)) continue
      // 斜線（休み）の日は入れない
      if (marks.some((m) => m.staffId === st.id && m.date === date)) continue
      const r = requests.find((x) => x.staffId === st.id && x.date === date)
      let ranges = []
      if (r?.kind === 'unavailable') continue
      if (r?.kind === 'available') {
        if (r.start && r.end) ranges.push(slotRange(r.start, r.end, open, n))
        if (r.start2 && r.end2) ranges.push(slotRange(r.start2, r.end2, open, n))
      } else if (st.kind === 'employee' || settings.includeNoRequest) {
        ranges = [[0, n]]
      }
      ranges = ranges.filter(([a, b]) => b > a)
      if (ranges.length) avail.set(st.id, { ranges, requested: r?.kind === 'available' })
    }
    days.push({ date, grid, have, used, avail, blocked: new Set(), done: false })
  }

  /** その日の一番埋めにくいポジションに1人入れる。入れられなければ false */
  const step = (day) => {
    const { date, grid, have, used, avail, blocked } = day
    const { n, open, need } = grid
    const deficit = (pos, i) => need[pos][i] - have[pos][i]
    for (;;) {
      // まだ足りないポジションのうち、任せられる人が一番少ないもの（埋めにくいもの）から
      let target = null
      for (const p of POSITIONS) {
        if (blocked.has(p.id)) continue
        const slots = []
        for (let i = 0; i < n; i++) if (deficit(p.id, i) > 0) slots.push(i)
        if (!slots.length) continue
        const cands = [...avail.entries()].filter(
          ([id, av]) =>
            !used.has(id) &&
            skillOf(staffById.get(id), p.id) >= settings.minSkill &&
            av.ranges.some(
              ([a, b]) =>
                (weekMin.get(id) ?? 0) + Math.min(minLen, b - a) * SLOT <= maxWeek && slots.some((i) => i >= a && i < b),
            ),
        )
        if (!cands.length) {
          blocked.add(p.id)
          continue
        }
        if (!target || cands.length < target.cands.length) target = { pos: p.id, cands }
      }
      if (!target) return false

      // 候補者ごとに、足りない時間を一番多く埋められる勤務時間を探して点数をつける
      let best = null
      for (const [id, av] of target.cands) {
        const sk = skillOf(staffById.get(id), target.pos)
        const usedMin = weekMin.get(id) ?? 0
        for (const [ra, rb] of av.ranges) {
          const rlen = rb - ra
          const lo = Math.min(minLen, rlen)
          const hi = Math.min(maxLen, rlen)
          for (let len = lo; len <= hi; len++) {
            if (usedMin + len * SLOT > maxWeek) break
            for (let a = ra; a + len <= rb; a++) {
              let cover = 0
              for (let i = a; i < a + len; i++) if (deficit(target.pos, i) > 0) cover++
              if (!cover) continue
              const score =
                cover * (1 + sk / 10) + // 足りない時間をどれだけ埋めるか × スキル
                len * 0.05 + // ある程度まとまった時間にする
                (av.requested ? 1.5 : 0) - // 希望を出した人を優先
                (usedMin / maxWeek) * 3 + // 週の時間が多い人は控えめに
                rand() * 0.4 // 同点の時のばらつき（別の案用）
              if (!best || score > best.score) best = { id, a, len, score }
            }
          }
        }
      }
      if (!best) {
        blocked.add(target.pos)
        continue
      }
      const start = open + best.a * SLOT
      const end = start + best.len * SLOT
      proposed.push({ staffId: best.id, date, start: fromMin(start), end: fromMin(end), position: target.pos })
      for (let i = best.a; i < best.a + best.len; i++) have[target.pos][i]++
      used.add(best.id)
      addWeek(best.id, best.len * SLOT)
      return true
    }
  }

  // 1日ずつ全部埋めるのではなく、全日を順番に1人ずつ埋める（週の後半が人不足にならないように）
  // 各回は人が多く必要な日（土日祝）から。土日祝は1回に2人ずつ
  for (let round = 0; round < 100; round++) {
    let progress = false
    for (const day of days) {
      // 土日祝は1回に2人ずつ（人手が足りないときに平日より優先される）
      const turns = isBusyDay(day.date) ? 2 : 1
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
  const noSkill = staff.filter((s) => !POSITIONS.some((p) => skillOf(s, p.id) >= settings.minSkill))
  if (noSkill.length) notes.push(`スキルが${settings.minSkill}以上のポジションがない人は候補にしていません：${noSkill.map((s) => s.name).join('、')}`)
  return { shifts: proposed, coverage, notes, settings }
}
