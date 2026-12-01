import { useState } from 'react'
import { WEEKDAYS, addDays, formatRange, startOfWeek, toDateKey } from '../lib/date'
import type { AppData, Proposal } from '../lib/store'
import { POSITIONS, SKILL_MAX } from '../../shared/positions.js'
import { holidayName, isBusyDay } from '../../shared/holidays.js'
import { DEFAULT_SETTINGS, normalizeSettings, type ProposedShift, type Settings } from '../../shared/scheduler.js'
import { CoverageReport } from './CoverageReport'
import { FairnessReport } from './FairnessReport'

type Props = {
  data: AppData
  weekStart: Date
  setWeekStart: (d: Date | ((d: Date) => Date)) => void
  onOpenSheet: () => void
}

const posById = new Map(POSITIONS.map((p) => [p.id, p]))
const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`

/** 店長用：スキル・希望・必要人数をもとにシフトを自動で提案する */
export function ProposalView({ data, weekStart, setWeekStart, onOpenSheet }: Props) {
  const [mode, setMode] = useState<'fill' | 'replace'>('fill')
  const [seed, setSeed] = useState(1)
  const [proposal, setProposal] = useState<(Proposal & { weekKey: string; mode: 'fill' | 'replace' }) | null>(null)
  const [busy, setBusy] = useState(false)
  // 理由を表示している提案シフト
  const [picked, setPicked] = useState<ProposedShift | null>(null)

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayKeys = days.map(toDateKey)
  const weekKey = dayKeys[0]
  const lock = data.locks.find((l) => l.weekStart === weekKey)
  const current = proposal?.weekKey === weekKey ? proposal : null

  const run = async (nextSeed: number) => {
    setBusy(true)
    setSeed(nextSeed)
    const p = await data.propose(weekKey, mode, nextSeed)
    setBusy(false)
    if (p) {
      setProposal({ ...p, weekKey, mode })
      setPicked(null)
    }
  }

  const apply = async () => {
    if (!current) return
    const msg =
      current.mode === 'replace'
        ? `${md(days[0])}〜${md(days[6])} の今のシフトをすべて消して、提案（${current.shifts.length}件）に置き換えます。よろしいですか？`
        : `${md(days[0])}〜${md(days[6])} に提案（${current.shifts.length}件）を追加します。よろしいですか？`
    if (!confirm(msg + (lock ? '\n※この週は確定済みです。' : ''))) return
    if (await data.applyProposal(weekKey, current.mode, current.shifts)) {
      setProposal(null)
      alert('シフト表に反映しました。シフト表で自由に直せます。')
      onOpenSheet()
    }
  }

  // 表示用：提案＋（残す場合は）今のシフト
  const nameOf = new Map(data.staff.map((s) => [s.id, s.name]))
  const existing = data.shifts.filter((s) => dayKeys.includes(s.date))
  const rows = data.staff.filter(
    (s) =>
      current?.shifts.some((x) => x.staffId === s.id) ||
      (current?.mode !== 'replace' && existing.some((x) => x.staffId === s.id)),
  )
  const shortageTotal = current ? Object.values(current.coverage).reduce((n, c) => n + c.shortages.length, 0) : 0
  const noSkills = data.staff.every((s) => !s.skills || Object.keys(s.skills).length === 0)

  return (
    <>
      <div className="row nav">
        <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, -7))}>
          ← 前週
        </button>
        <h3 className="week-label">
          {md(days[0])} 〜 {md(days[6])}
        </h3>
        <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, 7))}>
          次週 →
        </button>
        <button className="link" onClick={() => setWeekStart(startOfWeek(new Date()))}>
          今週
        </button>
      </div>

      {noSkills && (
        <p className="error">まだスキルが設定されていません。「スタッフ」タブでキッチン・ドリンク・ホール・裏（在庫）のスキルを付けてください。</p>
      )}

      <div className="ai-card">
        <div className="ai-head">
          <strong>AIシフト提案</strong>
          <span className="muted small">
            スタッフのスキル・シフト希望・必要人数をもとに作ります（このサーバーの中だけで計算し、外部には送りません）
          </span>
        </div>
        <div className="row">
          <label className="radio">
            <input type="radio" checked={mode === 'fill'} onChange={() => setMode('fill')} />
            今のシフトは残して、足りない所だけ埋める
          </label>
          <label className="radio">
            <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />
            この週を一から作り直す
          </label>
        </div>
        <div className="row">
          <button onClick={() => run(1)} disabled={busy}>
            {busy ? '作成中…' : '✨ 提案を作成'}
          </button>
          {current && (
            <button className="secondary" onClick={() => run(seed + 1)} disabled={busy}>
              別の案を出す
            </button>
          )}
          {lock && <span className="badge">🔒 この週は確定済み</span>}
        </div>
      </div>

      {current && (
        <div className="proposal">
          <div className="row">
            <h3 className="section-title" style={{ margin: 0 }}>
              提案：{current.shifts.length}件のシフト
            </h3>
            <span className={shortageTotal ? 'badge warn' : 'badge'}>
              {shortageTotal ? `人が足りない所 ${shortageTotal}か所` : '必要人数をすべて満たしています'}
            </span>
            <span className="grow" />
            <button onClick={apply}>この提案をシフト表に反映</button>
          </div>
          {current.notes.map((n, i) => (
            <p key={i} className="muted small">
              ※ {n}
            </p>
          ))}

          <div className="table-wrap">
            <table className="proposal-table">
              <thead>
                <tr>
                  <th>名前</th>
                  {days.map((d, i) => {
                    const hol = holidayName(dayKeys[i])
                    return (
                      <th key={dayKeys[i]} className={`wd-${d.getDay()} ${hol ? 'wd-0' : ''}`}>
                        {md(d)}({WEEKDAYS[d.getDay()]})
                        {hol && <div className="hol">{hol}</div>}
                        {isBusyDay(dayKeys[i]) && <div className="busy-tag">多め</div>}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">{nameOf.get(s.id)}</th>
                    {dayKeys.map((k) => {
                      const mine = current.shifts.filter((x) => x.staffId === s.id && x.date === k)
                      const old = current.mode === 'replace' ? [] : existing.filter((x) => x.staffId === s.id && x.date === k)
                      return (
                        <td key={k}>
                          {old.map((x) => (
                            <div key={x.id} className="p-old" title="今のシフト（そのまま残ります）">
                              {formatRange(x.start, x.end)}
                            </div>
                          ))}
                          {mine.map((x, i) => {
                            const p = posById.get(x.position)
                            return (
                              <button
                                key={i}
                                className={`p-new ${picked === x ? 'picked' : ''}`}
                                style={{ '--pos': p?.color } as React.CSSProperties}
                                onClick={() => setPicked(picked === x ? null : x)}
                                aria-pressed={picked === x}
                                title="押すと配置した理由を表示"
                              >
                                {formatRange(x.start, x.end)}
                                <span className="pos-tag">{p?.short}</span>
                              </button>
                            )
                          })}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            <span className="p-new-sample">新しい提案</span>　<span className="p-old">今のシフト</span>　 キ=キッチン ド=ドリンク ホ=ホール
            裏=裏（在庫）。<b>提案のシフトを押すと、配置した理由が出ます。</b>
          </p>

          {picked ? (
            <div className="reason-card" role="region" aria-label="配置した理由">
              <div className="reason-head">
                <strong>
                  {nameOf.get(picked.staffId)} ・ {picked.date.slice(5).replace('-', '/')} ・ {formatRange(picked.start, picked.end)}{' '}
                  {posById.get(picked.position)?.label}
                </strong>
                <button className="link" onClick={() => setPicked(null)}>
                  閉じる
                </button>
              </div>
              <div className="muted small">なぜこの人をこの時間に配置したのか</div>
              <ol>
                {picked.reasons.map((r, i) => (
                  <li key={i} className={r.startsWith('次点') ? 'runner' : ''}>
                    {r}
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <details className="how">
              <summary>AIの提案の考え方</summary>
              <ul>
                <li>足りないポジションのうち、任せられる人が少ないもの（埋めにくいもの）から埋めます。</li>
                <li>キッチンが足りなければキッチン評価の高い人、ホールならホール評価の高い人を優先します。ピークの時間帯は評価をより重く見ます。</li>
                <li>複数の業務ができる人は、専門の人で足りるときは温存し、人手が一番足りない所に回します。</li>
                <li>新人は、同じポジションのベテランがいる時間帯にだけ入れます。ベテランがいない時間帯にはベテランを優先します。</li>
                <li>週の勤務時間・土日祝・ピークの回数が、特定の人に偏らないようにします。</li>
                <li>土日祝は必要人数を多くし、人手が足りないときも先に埋めます。</li>
                <li>本人の希望（出勤できる時間）の範囲内だけで組み、「出勤できない」日や斜線の日には入れません。</li>
              </ul>
            </details>
          )}

          <CoverageReport dayKeys={dayKeys} coverage={current.coverage} />
          <FairnessReport
            data={data}
            weekStart={weekStart}
            title="提案どおりにした場合の公平性"
            shifts={[
              ...data.shifts.filter((x) => current.mode !== 'replace' || !dayKeys.includes(x.date)),
              ...current.shifts.map((x, i) => ({ ...x, id: `p${i}`, duties: [] })),
            ]}
          />
        </div>
      )}

      <SettingsEditor data={data} />
    </>
  )
}

/** 必要人数などの設定 */
function SettingsEditor({ data }: { data: AppData }) {
  const [draft, setDraft] = useState<Settings | null>(null)
  const s = draft ?? normalizeSettings(data.settings)
  const set = (patch: Partial<Settings>) => setDraft({ ...s, ...patch })
  const setBand = (i: number, patch: Partial<Settings['bands'][number]>) =>
    set({ bands: s.bands.map((b, k) => (k === i ? { ...b, ...patch } : b)) })
  const setCount = (i: number, which: 'weekday' | 'busy', pos: string, v: string) =>
    setBand(i, { [which]: { ...s.bands[i][which], [pos]: Math.max(0, Number(v) || 0) } })

  const save = async () => {
    if (await data.saveSettings(s)) {
      setDraft(null)
      alert('設定を保存しました')
    }
  }

  return (
    <details className="settings">
      <summary>必要人数などの設定（時間帯・平日／土日祝の人数・スキルの基準）</summary>
      <div className="row">
        <label>
          開店
          <input type="time" value={s.open} onChange={(e) => set({ open: e.target.value })} />
        </label>
        <label>
          閉店
          <input type="time" value={s.close} onChange={(e) => set({ close: e.target.value })} />
        </label>
        <label>
          一人前（以上）
          <select value={s.minSkill} onChange={(e) => set({ minSkill: Number(e.target.value) })}>
            {Array.from({ length: SKILL_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          ベテラン（以上）
          <select value={s.veteranSkill} onChange={(e) => set({ veteranSkill: Number(e.target.value) })}>
            {Array.from({ length: SKILL_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          新人でも入れる（以上）
          <select value={s.traineeMinSkill} onChange={(e) => set({ traineeMinSkill: Number(e.target.value) })}>
            {Array.from({ length: SKILL_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          週の上限（時間）
          <input type="number" min={1} max={80} value={s.maxWeeklyHours} onChange={(e) => set({ maxWeeklyHours: Number(e.target.value) })} />
        </label>
        <label>
          1回の最短（時間）
          <input type="number" min={1} max={12} step={0.5} value={s.minShiftHours} onChange={(e) => set({ minShiftHours: Number(e.target.value) })} />
        </label>
        <label>
          1回の最長（時間）
          <input type="number" min={1} max={16} step={0.5} value={s.maxShiftHours} onChange={(e) => set({ maxShiftHours: Number(e.target.value) })} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.includeNoRequest} onChange={(e) => set({ includeNoRequest: e.target.checked })} />
        シフト希望を出していないアルバイトも候補にする（社員は希望がなくても候補になります）
      </label>

      <div className="table-wrap">
        <table className="need-table">
          <thead>
            <tr>
              <th rowSpan={2}>時間帯</th>
              <th rowSpan={2}>時間</th>
              <th rowSpan={2}>ピーク</th>
              <th colSpan={POSITIONS.length}>平日の必要人数</th>
              <th colSpan={POSITIONS.length} className="busy-col">
                土日祝の必要人数
              </th>
            </tr>
            <tr>
              {POSITIONS.map((p) => (
                <th key={'w' + p.id} style={{ color: p.color }}>
                  {p.short}
                </th>
              ))}
              {POSITIONS.map((p) => (
                <th key={'b' + p.id} style={{ color: p.color }} className="busy-col">
                  {p.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.bands.map((b, i) => (
              <tr key={b.id}>
                <td>
                  <input className="w-label" value={b.label} onChange={(e) => setBand(i, { label: e.target.value })} aria-label="時間帯の名前" />
                </td>
                <td className="nowrap">
                  <input type="time" value={b.start} onChange={(e) => setBand(i, { start: e.target.value })} aria-label={`${b.label}の開始`} />
                  〜
                  <input type="time" value={b.end} onChange={(e) => setBand(i, { end: e.target.value })} aria-label={`${b.label}の終了`} />
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={b.peak}
                    onChange={(e) => setBand(i, { peak: e.target.checked })}
                    aria-label={`${b.label}はピーク`}
                  />
                </td>
                {(['weekday', 'busy'] as const).map((w) =>
                  POSITIONS.map((p) => (
                    <td key={w + p.id} className={w === 'busy' ? 'busy-col' : ''}>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        className="w-num"
                        value={b[w][p.id] ?? 0}
                        onChange={(e) => setCount(i, w, p.id, e.target.value)}
                        aria-label={`${b.label} ${w === 'busy' ? '土日祝' : '平日'} ${p.label}`}
                      />
                    </td>
                  )),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        キ=キッチン ド=ドリンク ホ=ホール 裏=裏（在庫管理）。祝日（振替休日を含む）は自動で「土日祝」の人数になります。
      </p>
      <div className="row">
        <button onClick={save} disabled={!draft}>
          設定を保存
        </button>
        {draft && (
          <button className="secondary" onClick={() => setDraft(null)}>
            元に戻す
          </button>
        )}
        <span className="grow" />
        <button className="link" onClick={() => setDraft(normalizeSettings(DEFAULT_SETTINGS))}>
          初期設定に戻す
        </button>
      </div>
    </details>
  )
}
