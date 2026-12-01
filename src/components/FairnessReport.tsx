import { useState } from 'react'
import { addDays, fmtHours, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { analyzeFairness } from '../../shared/scheduler.js'

type Props = {
  data: AppData
  weekStart: Date
  /** 提案のプレビューなど、表示に使うシフト（省略時は今のシフト表） */
  shifts?: { id: string; staffId: string; date: string; start: string; end: string; duties?: string[] }[]
  title?: string
}

/** シフトの公平性分析：特定の人に土日祝・ピーク・担当・長時間が偏っていないか */
export function FairnessReport({ data, weekStart, shifts, title = 'シフトの公平性' }: Props) {
  const [weeks, setWeeks] = useState<1 | 4>(1)
  // 4週の場合は、選んでいる週を最後にした直近4週
  const first = addDays(weekStart, -(weeks - 1) * 7)
  const dayKeys = Array.from({ length: weeks * 7 }, (_, i) => toDateKey(addDays(first, i)))
  const { rows, avg } = analyzeFairness({
    dayKeys,
    staff: data.staff,
    shifts: shifts ?? data.shifts,
    requests: data.requests,
    settings: data.settings,
  })
  const working = rows.filter((r) => r.days > 0 || r.wanted > 0)
  const max = {
    hours: Math.max(1, ...working.map((r) => r.hours)),
    busyDays: Math.max(1, ...working.map((r) => r.busyDays)),
    peakHours: Math.max(1, ...working.map((r) => r.peakHours)),
  }
  const flagged = working.filter((r) => r.flags.length)

  return (
    <section className="fairness">
      <div className="row">
        <h3 className="section-title" style={{ margin: 0 }}>
          {title}
        </h3>
        <span className={flagged.length ? 'badge warn' : 'badge'}>
          {flagged.length ? `偏りのある人 ${flagged.length}人` : '大きな偏りはありません'}
        </span>
        <span className="grow" />
        <div className="seg-mini" role="radiogroup" aria-label="期間">
          {([1, 4] as const).map((w) => (
            <button key={w} role="radio" aria-checked={weeks === w} className={weeks === w ? 'on' : ''} onClick={() => setWeeks(w)}>
              {w === 1 ? 'この週' : '直近4週'}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        {dayKeys[0].slice(5).replace('-', '/')}〜{dayKeys[dayKeys.length - 1].slice(5).replace('-', '/')}。平均：勤務
        {fmtHours(avg.hours)}時間・土日祝{fmtHours(avg.busyDays)}日・ピーク{fmtHours(avg.peakHours)}時間（出勤した人の平均）
      </p>
      <div className="table-wrap">
        <table className="fair-table">
          <thead>
            <tr>
              <th>名前</th>
              <th>勤務時間</th>
              <th>土日祝</th>
              <th>ピーク時間</th>
              <th>担当</th>
              <th>希望が通った日</th>
              <th>気になる点</th>
            </tr>
          </thead>
          <tbody>
            {working.map((r) => (
              <tr key={r.staffId} className={r.flags.length ? 'flagged' : ''}>
                <th scope="row">
                  {r.name}
                  {r.kind === 'employee' && <span className="muted small"> 社員</span>}
                </th>
                <Bar value={r.hours} max={max.hours} avg={avg.hours} unit="h" />
                <Bar value={r.busyDays} max={max.busyDays} avg={avg.busyDays} unit="日" />
                <Bar value={r.peakHours} max={max.peakHours} avg={avg.peakHours} unit="h" />
                <td className="num">{r.duties}</td>
                <td className="num">{r.wanted ? `${r.granted}/${r.wanted}日` : '－'}</td>
                <td className="flags">
                  {r.flags.map((f) => (
                    <span key={f} className="flag">
                      {f}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        棒の縦線は平均です。平均の1.5倍以上の土日祝・ピーク、希望が4割未満しか通っていない人などに印がつきます。
      </p>
    </section>
  )
}

function Bar({ value, max, avg, unit }: { value: number; max: number; avg: number; unit: string }) {
  const high = value > avg * 1.5 && value > 0
  return (
    <td className="bar-cell">
      <div className="bar">
        <span className={high ? 'high' : ''} style={{ width: `${(value / max) * 100}%` }} />
        <i style={{ left: `${(avg / max) * 100}%` }} aria-hidden="true" />
      </div>
      <span className="num">
        {fmtHours(value)}
        {unit}
      </span>
    </td>
  )
}
