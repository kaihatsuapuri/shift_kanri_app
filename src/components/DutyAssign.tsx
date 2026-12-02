import type { Shift } from '../types'
import { confirmDialog, notify } from '../lib/ui'
import { WEEKDAYS, formatRange } from '../lib/date'
import type { AppData } from '../lib/store'
import { DUTIES } from '../../shared/duties.js'

type Props = {
  days: Date[]
  dayKeys: string[]
  today: string
  data: AppData
}

/** 店長用：日ごとに ゴミチェ・トイチェ・洗濯・モー掃き を誰がやるか振り分ける */
export function DutyAssign({ days, dayKeys, today, data }: Props) {
  const order = new Map(data.staff.map((s, i) => [s.id, i]))
  const nameOf = new Map(data.staff.map((s) => [s.id, s.name]))

  // その日に出勤しているシフト（シフト表の並び順 → 開始時刻順）
  const shiftsOn = (date: string) =>
    data.shifts
      .filter((s) => s.date === date && order.has(s.staffId))
      .sort((a, b) => order.get(a.staffId)! - order.get(b.staffId)! || a.start.localeCompare(b.start))

  const assigned = (date: string, dutyId: string) => shiftsOn(date).find((s) => s.duties.includes(dutyId))

  // 今週の担当回数（偏りの確認用）
  const weekShifts = data.shifts.filter((s) => dayKeys.includes(s.date))
  const counts = new Map<string, number>()
  for (const s of weekShifts) if (s.duties.length) counts.set(s.staffId, (counts.get(s.staffId) ?? 0) + s.duties.length)

  const label = (s: Shift, list: Shift[]) => {
    const twice = list.filter((x) => x.staffId === s.staffId).length > 1
    return `${nameOf.get(s.staffId)}${twice ? ` (${formatRange(s.start, s.end)})` : ''}`
  }

  /** 空いている担当を、今週の担当回数が少ない人から順に割り当てる */
  const autoAssign = () => {
    const cnt = new Map(counts)
    const items: { date: string; dutyId: string; shiftId: string }[] = []
    for (const date of dayKeys) {
      const list = shiftsOn(date)
      if (!list.length) continue
      // その日すでに担当を持っている人（同じ日に担当が重ならないよう優先度を下げる）
      const dayLoad = new Map<string, number>()
      for (const s of list) if (s.duties.length) dayLoad.set(s.staffId, (dayLoad.get(s.staffId) ?? 0) + s.duties.length)
      for (const d of DUTIES) {
        if (list.some((s) => s.duties.includes(d.id))) continue
        const pick = [...list].sort(
          (a, b) =>
            (dayLoad.get(a.staffId) ?? 0) - (dayLoad.get(b.staffId) ?? 0) ||
            (cnt.get(a.staffId) ?? 0) - (cnt.get(b.staffId) ?? 0) ||
            order.get(a.staffId)! - order.get(b.staffId)!,
        )[0]
        items.push({ date, dutyId: d.id, shiftId: pick.id })
        dayLoad.set(pick.staffId, (dayLoad.get(pick.staffId) ?? 0) + 1)
        cnt.set(pick.staffId, (cnt.get(pick.staffId) ?? 0) + 1)
      }
    }
    if (!items.length) return notify('空いている担当はありません')
    data.assignDuties(items)
  }

  const clearAll = async () => {
    if (!(await confirmDialog('今週の担当をすべて外しますか？', { ok: '外す', danger: true }))) return
    const items = dayKeys.flatMap((date) =>
      DUTIES.filter((d) => assigned(date, d.id)).map((d) => ({ date, dutyId: d.id, shiftId: null })),
    )
    data.assignDuties(items)
  }

  const unassigned = dayKeys.reduce(
    (n, date) => n + (shiftsOn(date).length ? DUTIES.filter((d) => !assigned(date, d.id)).length : 0),
    0,
  )

  return (
    <section className="duty-assign no-print">
      <div className="row">
        <h3>担当の振り分け</h3>
        <span className={unassigned ? 'badge warn' : 'badge'}>{unassigned ? `未定 ${unassigned}件` : 'すべて決定'}</span>
        <span className="grow" />
        <button className="secondary" onClick={autoAssign}>
          空いている担当を自動で振り分け
        </button>
        <button className="link danger" onClick={clearAll}>
          全部外す
        </button>
      </div>
      <div className="table-wrap">
        <table className="duty-table">
          <thead>
            <tr>
              <th>担当</th>
              {days.map((d, i) => (
                <th key={dayKeys[i]} className={`${dayKeys[i] === today ? 'today' : ''} wd-${d.getDay()}`}>
                  {d.getMonth() + 1}/{d.getDate()}({WEEKDAYS[d.getDay()]})
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DUTIES.map((duty) => (
              <tr key={duty.id}>
                <th scope="row">
                  <span className="legend-ring" style={{ borderColor: duty.color }} /> {duty.label}
                </th>
                {dayKeys.map((date) => {
                  const list = shiftsOn(date)
                  const cur = assigned(date, duty.id)
                  return (
                    <td key={date} className={list.length && !cur ? 'empty' : ''}>
                      {list.length === 0 ? (
                        <span className="muted small">出勤なし</span>
                      ) : (
                        <select
                          value={cur?.id ?? ''}
                          onChange={(e) =>
                            data.assignDuties([{ date, dutyId: duty.id, shiftId: e.target.value || null }])
                          }
                          aria-label={`${date} ${duty.label}`}
                          style={cur ? { borderColor: duty.color } : undefined}
                        >
                          <option value="">（未定）</option>
                          {list.map((s) => (
                            <option key={s.id} value={s.id}>
                              {label(s, list)}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {counts.size > 0 && (
        <p className="muted small">
          今週の担当回数：
          {data.staff
            .filter((s) => counts.has(s.id))
            .map((s) => `${s.name} ${counts.get(s.id)}`)
            .join('、')}
        </p>
      )}
    </section>
  )
}
