import { WEEKDAYS, fmtHours, formatRange, monthGridDays, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import type { Staff } from '../types'
import { holidayName } from '../../shared/holidays.js'
import { netHours } from '../../shared/hours.js'

type Props = {
  month: Date
  today: string
  data: AppData
  me?: Staff
  onOpenWeek: (d: Date) => void
}

export function MonthView({ month, today, data, me, onOpenWeek }: Props) {
  const days = monthGridDays(month)
  const staffById = new Map(data.staff.map((s) => [s.id, s]))
  const monthKey = toDateKey(month).slice(0, 7)

  const visible = me ? data.shifts.filter((s) => s.staffId === me.id) : data.shifts
  const monthShifts = visible.filter((s) => s.date.startsWith(monthKey))
  const totalHours = monthShifts.reduce((sum, s) => sum + netHours(s, data.breaks), 0)

  return (
    <>
      <p className="muted">
        {me ? `${me.name}さんの` : '全員の'}今月のシフト：{monthShifts.length}件 / 合計 {fmtHours(totalHours)}時間（実働）
        {!me && '（日付をクリックするとその週を編集できます）'}
      </p>
      <div className="month-grid">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div key={wd} className={`month-head wd-${wd}`}>
            {WEEKDAYS[wd]}
          </div>
        ))}
        {days.map((d) => {
          const key = toDateKey(d)
          const dayShifts = visible
            .filter((s) => s.date === key)
            .sort((a, b) => a.start.localeCompare(b.start))
          const outside = d.getMonth() !== month.getMonth()
          return (
            <button
              key={key}
              className={`month-cell ${outside ? 'outside' : ''} ${key === today ? 'today' : ''}`}
              onClick={() => onOpenWeek(d)}
            >
              <span className={`day-num wd-${holidayName(key) ? 0 : d.getDay()}`}>
                {d.getDate()}
                {holidayName(key) && <span className="hol-inline"> {holidayName(key)}</span>}
              </span>
              {dayShifts.map((s) => {
                const st = staffById.get(s.staffId)
                return (
                  <span key={s.id} className="chip" style={{ background: st?.color }} title={`${st?.name} ${formatRange(s.start, s.end)}`}>
                    {!me && <span className="chip-name">{st?.name}</span>}
                    <span className={me ? '' : 'chip-time'}>{formatRange(s.start, s.end)}</span>
                  </span>
                )
              })}
              {me && dayShifts.length === 0 && data.marks.some((m) => m.staffId === me.id && m.date === key) && (
                <span className="chip off">休み</span>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}
