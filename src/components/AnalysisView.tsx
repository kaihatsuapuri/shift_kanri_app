import { addDays, startOfWeek, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { dayCoverage } from '../../shared/scheduler.js'
import { CoverageReport } from './CoverageReport'
import { FairnessReport } from './FairnessReport'

type Props = {
  data: AppData
  weekStart: Date
  setWeekStart: (d: Date | ((d: Date) => Date)) => void
}

const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`

/** 管理者画面の「分析」：今のシフト表の 人員の過不足 と 公平性 */
export function AnalysisView({ data, weekStart, setWeekStart }: Props) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayKeys = days.map(toDateKey)
  const staffById = new Map(data.staff.map((s) => [s.id, s]))
  const coverage = Object.fromEntries(
    dayKeys.map((k) => [k, dayCoverage(k, data.shifts.filter((s) => s.date === k), staffById, data.settings)]),
  )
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
      <CoverageReport dayKeys={dayKeys} coverage={coverage} />
      <FairnessReport data={data} weekStart={weekStart} />
    </>
  )
}
