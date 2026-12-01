import { useState } from 'react'
import type { ShiftRequest } from '../types'
import { formatDateJa } from '../lib/date'

type Props = {
  date: string
  request?: ShiftRequest
  onSave: (r: Omit<ShiftRequest, 'id' | 'staffId' | 'date'>) => void
  onDelete?: () => void
  onClose: () => void
}

export function RequestDialog({ date, request, onSave, onDelete, onClose }: Props) {
  const [kind, setKind] = useState<ShiftRequest['kind']>(request?.kind ?? 'available')
  const [start, setStart] = useState(request?.start ?? '10:00')
  const [end, setEnd] = useState(request?.end ?? '18:00')
  const [note, setNote] = useState(request?.note ?? '')

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3>{formatDateJa(date)} の希望</h3>
        <div className="row seg">
          <button
            className={kind === 'available' ? '' : 'secondary'}
            onClick={() => setKind('available')}
          >
            出勤できる
          </button>
          <button
            className={kind === 'unavailable' ? 'danger' : 'secondary'}
            onClick={() => setKind('unavailable')}
          >
            出勤できない
          </button>
        </div>
        {kind === 'available' && (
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
        )}
        <label className="block">
          メモ（任意）
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：午前のみ" />
        </label>
        <div className="row end">
          {onDelete && (
            <button className="danger" onClick={onDelete}>
              取り消し
            </button>
          )}
          <button className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button
            onClick={() =>
              onSave(
                kind === 'available'
                  ? { kind, start, end, note: note.trim() || undefined }
                  : { kind, note: note.trim() || undefined },
              )
            }
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
