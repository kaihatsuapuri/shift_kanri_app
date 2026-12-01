import { useState } from 'react'
import type { Shift, Staff } from '../types'

type Props = {
  staff: Staff
  date: string
  shift?: Shift
  onSave: (start: string, end: string) => void
  onDelete?: () => void
  onClose: () => void
}

export function ShiftDialog({ staff, date, shift, onSave, onDelete, onClose }: Props) {
  const [start, setStart] = useState(shift?.start ?? '10:00')
  const [end, setEnd] = useState(shift?.end ?? '18:00')

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3>
          {staff.name} ・ {date}
        </h3>
        <div className="row">
          <label>
            開始
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            終了
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <div className="row end">
          {onDelete && (
            <button className="danger" onClick={onDelete}>
              削除
            </button>
          )}
          <button className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button onClick={() => onSave(start, end)}>保存</button>
        </div>
      </div>
    </div>
  )
}
