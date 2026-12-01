import { useState } from 'react'
import type { Shift, Staff } from '../types'
import { WEEKDAYS, addDays, fmtHours, formatRange, formatRequestTimes, hoursBetween, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { DUTIES } from '../../shared/duties.js'
import { ShiftDialog } from './ShiftDialog'

type Props = {
  weekStart: Date
  today: string
  data: AppData
  /** スタッフとして見ているときはそのスタッフ（閲覧のみ） */
  me?: Staff
}

const dutyById = new Map(DUTIES.map((d) => [d.id, d]))

/** 担当の色丸を重ねて表示（紙のシフト表で時間を色ペンで囲むのと同じ） */
function ShiftText({ shift }: { shift: Shift }) {
  const colors = shift.duties.map((id) => dutyById.get(id)?.color).filter(Boolean) as string[]
  // 色の輪を内側から順に重ね、輪の間に紙色の隙間を入れる
  const shadow = colors
    .flatMap((c, i) => [`0 0 0 ${1.5 + i * 2.5}px ${c}`, `0 0 0 ${2.5 + i * 2.5}px var(--paper)`])
    .slice(0, -1)
    .join(', ')
  return (
    <span
      className={`shift-text ${colors.length ? 'circled' : ''}`}
      style={colors.length ? { boxShadow: shadow, margin: `${1 + colors.length * 2.5}px` } : undefined}
      title={shift.duties.map((id) => dutyById.get(id)?.label).join('・') || undefined}
    >
      {formatRange(shift.start, shift.end)}
    </span>
  )
}

const dayHours = (list: Shift[]) => list.reduce((sum, s) => sum + hoursBetween(s.start, s.end), 0)

export function WeekTable({ weekStart, today, data, me }: Props) {
  const [editing, setEditing] = useState<{ staffId: string; date: string } | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayKeys = days.map(toDateKey)
  const weekKey = dayKeys[0]
  // canEdit = 店長（全員分・備考・担当を編集できる）
  const canEdit = !me
  const lock = data.locks.find((l) => l.weekStart === weekKey)
  // スタッフは自分の行だけ、確定前の週だけ時間を変更できる
  const canEditRow = (staffId: string) => canEdit || (me?.id === staffId && !lock)

  const shiftsOf = (staffId: string, date: string) =>
    data.shifts.filter((s) => s.staffId === staffId && s.date === date).sort((a, b) => a.start.localeCompare(b.start))
  const findReq = (staffId: string, date: string) =>
    data.requests.find((r) => r.staffId === staffId && r.date === date)
  const noteOf = (staffId: string) =>
    data.notes.find((n) => n.staffId === staffId && n.weekStart === weekKey)?.note ?? ''

  const parts = data.staff.filter((s) => s.kind !== 'employee')
  const employees = data.staff.filter((s) => s.kind === 'employee')
  const idsOf = (list: Staff[]) => new Set(list.map((s) => s.id))
  const partIds = idsOf(parts)

  const weekShifts = data.shifts.filter((s) => s.date >= dayKeys[0] && s.date <= dayKeys[6])
  const partTotals = dayKeys.map((k) => dayHours(weekShifts.filter((s) => s.date === k && partIds.has(s.staffId))))
  const allTotals = dayKeys.map((k) => dayHours(weekShifts.filter((s) => s.date === k)))
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

  const editNote = (s: Staff) => {
    if (!canEdit) return
    const next = prompt(`${s.name} さんの備考`, noteOf(s.id))
    if (next !== null) data.setNote(s.id, weekKey, next)
  }

  const renderRow = (s: Staff) => {
    const weekTotal = dayHours(weekShifts.filter((x) => x.staffId === s.id))
    const note = noteOf(s.id)
    return (
      <tr key={s.id} className={me?.id === s.id ? 'mine' : ''}>
        <th scope="row" className="name">
          {s.name}
        </th>
        {dayKeys.map((key) => {
          const list = shiftsOf(s.id, key)
          const req = canEdit && list.length === 0 ? findReq(s.id, key) : undefined
          return (
            <td key={key} className={`slot ${key === today ? 'today' : ''}`}>
              <button
                className="slot-btn"
                disabled={!canEditRow(s.id)}
                onClick={() => setEditing({ staffId: s.id, date: key })}
                aria-label={`${s.name} ${key} のシフト`}
              >
                {list.map((sh) => (
                  <span key={sh.id} className="slot-line">
                    <ShiftText shift={sh} />
                  </span>
                ))}
                {req && (
                  <span className={`req-hint no-print ${req.kind === 'available' ? 'ok' : 'ng'}`}>
                    {req.kind === 'available'
                      ? formatRequestTimes(req)
                          .split(' / ')
                          .map((t, i) => <span key={i} className="req-hint-line">{i === 0 ? `希望 ${t}` : t}</span>)
                      : '× 不可'}
                  </span>
                )}
              </button>
            </td>
          )
        })}
        <td className={`remarks ${canEdit ? 'editable' : ''}`} onClick={() => editNote(s)}>
          {s.kind === 'employee' && <div className="remarks-total">{fmtHours(weekTotal)}</div>}
          {note && <div className="remarks-note">{note}</div>}
        </td>
      </tr>
    )
  }

  if (data.staff.length === 0) {
    return <p className="muted">{canEdit ? '管理者画面の「スタッフ」から追加すると、シフト表が表示されます。' : 'スタッフがいません。'}</p>
  }

  const editingStaff = editing && data.staff.find((s) => s.id === editing.staffId)

  return (
    <>
      <div className={`lock-banner no-print ${lock ? 'locked' : ''}`}>
        {lock ? (
          <>
            🔒 この週のシフトは<strong>確定済み</strong>です
            {canEdit ? '（店長は引き続き変更できます。確定の解除は管理者画面から）' : '。変更したいときは店長に相談してください。'}
          </>
        ) : canEdit ? (
          <>この週は<strong>未確定</strong>です。スタッフは自分の行の時間を変更できます。</>
        ) : (
          <>この週は<strong>未確定</strong>です。<strong>自分の行</strong>のマスを押すと時間を変更できます。</>
        )}
      </div>
      <div className="sheet">
        <div className="sheet-title">シ フ ト 表</div>
        <div className="sheet-meta">
          <span>{weekStart.getFullYear()}年</span>
          <span className="sheet-legend">
            {DUTIES.map((d) => (
              <span key={d.id}>
                <span className="legend-ring" style={{ borderColor: d.color }} />={d.label}
              </span>
            ))}
          </span>
        </div>
        <div className="table-wrap">
          <table className="sheet-table">
            <colgroup>
              <col className="col-name" />
              {dayKeys.map((k) => (
                <col key={k} />
              ))}
              <col className="col-remarks" />
            </colgroup>
            <thead>
              <tr>
                <th />
                {days.map((d, i) => (
                  <th key={dayKeys[i]} className={`${dayKeys[i] === today ? 'today' : ''} wd-${d.getDay()}`}>
                    {d.getMonth() + 1}/{d.getDate()}
                    <br />({WEEKDAYS[d.getDay()]})
                  </th>
                ))}
                <th>備 考</th>
              </tr>
            </thead>
            <tbody>
              {parts.map(renderRow)}
              {employees.length > 0 && (
                <tr className="section-gap" aria-hidden="true">
                  <td colSpan={9} />
                </tr>
              )}
              {employees.map(renderRow)}
            </tbody>
            <tfoot>
              <tr className="sum">
                <th scope="row">合 計</th>
                {partTotals.map((h, i) => (
                  <td key={dayKeys[i]}>{fmtHours(h)}</td>
                ))}
                <td>{fmtHours(sum(partTotals))}</td>
              </tr>
              <tr className="grand">
                <th scope="row">(総合計)</th>
                {allTotals.map((h, i) => (
                  <td key={dayKeys[i]}>({fmtHours(h)})</td>
                ))}
                <td>({fmtHours(sum(allTotals))})</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {canEdit && (
        <p className="muted small no-print">
          マスをクリックしてシフトを入力（例：6.5-14）。備考欄もクリックで編集できます。担当の振り分けと週の確定は「管理者画面」から行います。
        </p>
      )}

      {editing && editingStaff && (
        <ShiftDialog
          staff={editingStaff}
          date={editing.date}
          shifts={shiftsOf(editing.staffId, editing.date)}
          request={findReq(editing.staffId, editing.date)}
          canEditDuties={canEdit}
          onClose={() => setEditing(null)}
          onSave={async (next) => {
            const ok = await data.saveDayShifts(
              editing.staffId,
              editing.date,
              next,
              shiftsOf(editing.staffId, editing.date),
            )
            if (ok) setEditing(null)
          }}
        />
      )}
    </>
  )
}
