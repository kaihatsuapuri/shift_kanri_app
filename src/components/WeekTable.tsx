import { useState } from 'react'
import type { Shift, Staff } from '../types'
import { WEEKDAYS, addDays, hoursBetween, toDateKey } from '../lib/date'
import { ShiftDialog } from './ShiftDialog'

type Props = {
  weekStart: Date
  staff: Staff[]
  shifts: Shift[]
  onUpsert: (shift: Shift) => void
  onDelete: (id: string) => void
}

type Editing = { staffId: string; date: string; shift?: Shift }

export function WeekTable({ weekStart, staff, shifts, onUpsert, onDelete }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const today = toDateKey(new Date())

  const find = (staffId: string, date: string) =>
    shifts.find((s) => s.staffId === staffId && s.date === date)

  if (staff.length === 0) {
    return <p className="muted">左の「スタッフ」から追加すると、シフト表が表示されます。</p>
  }

  const editingStaff = editing && staff.find((s) => s.id === editing.staffId)

  return (
    <>
      <div className="table-wrap">
        <table className="week">
          <thead>
            <tr>
              <th>スタッフ</th>
              {days.map((d) => {
                const key = toDateKey(d)
                return (
                  <th key={key} className={`${key === today ? 'today' : ''} wd-${d.getDay()}`}>
                    {d.getMonth() + 1}/{d.getDate()}
                    <br />({WEEKDAYS[d.getDay()]})
                  </th>
                )
              })}
              <th>合計</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => {
              let total = 0
              return (
                <tr key={s.id}>
                  <th scope="row">
                    <span className="dot" style={{ background: s.color }} />
                    {s.name}
                  </th>
                  {days.map((d) => {
                    const key = toDateKey(d)
                    const shift = find(s.id, key)
                    if (shift) total += hoursBetween(shift.start, shift.end)
                    return (
                      <td key={key} className={key === today ? 'today' : ''}>
                        <button
                          className={shift ? 'cell filled' : 'cell'}
                          style={shift ? { background: s.color } : undefined}
                          onClick={() => setEditing({ staffId: s.id, date: key, shift })}
                          aria-label={`${s.name} ${key} のシフト`}
                        >
                          {shift ? `${shift.start}〜${shift.end}` : '＋'}
                        </button>
                      </td>
                    )
                  })}
                  <td className="total">{total ? `${total.toFixed(1)}h` : '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {editing && editingStaff && (
        <ShiftDialog
          staff={editingStaff}
          date={editing.date}
          shift={editing.shift}
          onClose={() => setEditing(null)}
          onSave={(start, end) => {
            onUpsert({
              id: editing.shift?.id ?? crypto.randomUUID(),
              staffId: editing.staffId,
              date: editing.date,
              start,
              end,
            })
            setEditing(null)
          }}
          onDelete={
            editing.shift
              ? () => {
                  onDelete(editing.shift!.id)
                  setEditing(null)
                }
              : undefined
          }
        />
      )}
    </>
  )
}
