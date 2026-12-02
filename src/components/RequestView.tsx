import { confirmDialog } from '../lib/ui'
import { useState } from 'react'
import type { ShiftRequest, Staff } from '../types'
import { WEEKDAYS, formatRequestTimes, monthGridDays, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { RequestDialog } from './RequestDialog'
import { buildPresets } from '../lib/presets'

type Props = {
  month: Date
  today: string
  data: AppData
  /** スタッフとして見ているときはそのスタッフ。店長なら undefined */
  me?: Staff
}

function requestLabel(r: ShiftRequest) {
  return r.kind === 'available' ? `○ ${formatRequestTimes(r)}` : '× 不可'
}

/** スタッフ：自分の希望をカレンダーで入力 / 店長：全員の希望を一覧 */
export function RequestView({ month, today, data, me }: Props) {
  return me ? (
    <StaffRequestCalendar month={month} today={today} data={data} me={me} />
  ) : (
    <ManagerRequestTable month={month} today={today} data={data} />
  )
}

function StaffRequestCalendar({ month, today, data, me }: Props & { me: Staff }) {
  const [editing, setEditing] = useState<string | null>(null)
  const days = monthGridDays(month)
  const mine = data.requests.filter((r) => r.staffId === me.id)
  const find = (date: string) => mine.find((r) => r.date === date)
  const editingReq = editing ? find(editing) : undefined
  const dayOff = (date: string) => data.marks.some((m) => m.staffId === me.id && m.date === date)
  /** 休み（斜線）の日は希望を出せない。斜線を外すか確認してから入力へ */
  const open = async (date: string) => {
    if (dayOff(date)) {
      const md = `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`
      const yes = await confirmDialog(`${md} は休み（斜線）の日です`, {
        message: '斜線を外して、希望を入力しますか？',
        ok: '斜線を外して入力',
      })
      if (!yes || !(await data.setMark(me.id, date, false))) return
    }
    setEditing(date)
  }

  return (
    <>
      <p className="muted">日付をタップして、出勤できる日・できない日を入力してください。斜線の日は「休み」です。</p>
      <div className="month-grid">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div key={wd} className={`month-head wd-${wd}`}>
            {WEEKDAYS[wd]}
          </div>
        ))}
        {days.map((d) => {
          const key = toDateKey(d)
          const req = find(key)
          const outside = d.getMonth() !== month.getMonth()
          return (
            <button
              key={key}
              className={`month-cell ${outside ? 'outside' : ''} ${key === today ? 'today' : ''} ${dayOff(key) ? 'day-off' : ''}`}
              onClick={() => open(key)}
              disabled={key < today}
            >
              <span className={`day-num wd-${d.getDay()}`}>{d.getDate()}</span>
              {dayOff(key) ? (
                <span className="chip off">休み</span>
              ) : req && (
                <span className={`chip ${req.kind === 'available' ? 'ok' : 'ng'}`}>
                  {requestLabel(req)}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {editing && (
        <RequestDialog
          date={editing}
          request={editingReq}
          presets={buildPresets(data.shifts, me.id, editing)}
          onClose={() => setEditing(null)}
          onSave={(r) => {
            data.upsertRequest({ ...r, id: editingReq?.id ?? crypto.randomUUID(), staffId: me.id, date: editing })
            setEditing(null)
          }}
          onDelete={
            editingReq
              ? () => {
                  data.deleteRequest(editingReq.id)
                  setEditing(null)
                }
              : undefined
          }
        />
      )}
    </>
  )
}

function ManagerRequestTable({ month, today, data }: Omit<Props, 'me'>) {
  const days = monthGridDays(month).filter((d) => d.getMonth() === month.getMonth())
  if (data.staff.length === 0) return <p className="muted">スタッフがいません。</p>

  const find = (staffId: string, date: string) =>
    data.requests.find((r) => r.staffId === staffId && r.date === date)

  return (
    <>
      <p className="muted">スタッフから提出された希望の一覧です（○ 出勤可 / × 不可 / 斜線 休み）。</p>
      <div className="table-wrap">
        <table className="week requests">
          <thead>
            <tr>
              <th>スタッフ</th>
              {days.map((d) => {
                const key = toDateKey(d)
                return (
                  <th key={key} className={`${key === today ? 'today' : ''} wd-${d.getDay()}`}>
                    {d.getDate()}
                    <br />
                    {WEEKDAYS[d.getDay()]}
                  </th>
                )
              })}
              <th>提出</th>
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => {
              let count = 0
              return (
                <tr key={s.id}>
                  <th scope="row">
                    <span className="dot" style={{ background: s.color }} />
                    {s.name}
                  </th>
                  {days.map((d) => {
                    const key = toDateKey(d)
                    const r = find(s.id, key)
                    const off = data.marks.some((m) => m.staffId === s.id && m.date === key)
                    if (r) count++
                    return (
                      <td
                        key={key}
                        className={`${key === today ? 'today' : ''} ${off ? 'slashed' : r ? (r.kind === 'available' ? 'ok' : 'ng') : ''}`}
                        title={off ? '休み（斜線）' : r ? `${requestLabel(r)}${r.note ? `（${r.note}）` : ''}` : undefined}
                      >
                        {off ? '' : r ? (r.kind === 'available' ? '○' : '×') : ''}
                        {r?.note && <span className="note-mark">*</span>}
                      </td>
                    )
                  })}
                  <td className="total">{count}日</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">* はメモ付き。マウスを乗せると内容が見られます。</p>
    </>
  )
}
