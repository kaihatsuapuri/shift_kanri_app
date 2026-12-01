import { useState } from 'react'
import { WEEKDAYS, addDays, formatRange, startOfWeek, toDateKey } from '../lib/date'
import type { AppData, Proposal } from '../lib/store'
import { POSITIONS } from '../../shared/positions.js'
import { holidayName, isBusyDay } from '../../shared/holidays.js'
import type { ProposedShift } from '../../shared/scheduler.js'
import { CoverageReport } from './CoverageReport'
import { FairnessReport } from './FairnessReport'

type Props = {
  data: AppData
  weekStart: Date
  setWeekStart: (d: Date | ((d: Date) => Date)) => void
  onOpenSheet: () => void
  onOpenSettings: () => void
}

const posById = new Map(POSITIONS.map((p) => [p.id, p]))
const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`

/** 店長用：スキル・希望・必要人数をもとにシフトを自動で提案する */
export function ProposalView({ data, weekStart, setWeekStart, onOpenSheet, onOpenSettings }: Props) {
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

      <p className="muted small" style={{ marginTop: 20 }}>
        人数・ピーク時間帯・AIの基準は{' '}
        <button className="link" onClick={onOpenSettings}>
          「人数・ピーク設定」
        </button>
        で変えられます。
      </p>
    </>
  )
}
