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
  // 2回目（午前＋午後のように分けて入る場合）
  const [split, setSplit] = useState(Boolean(request?.start2 && request?.end2))
  const [start2, setStart2] = useState(request?.start2 ?? '17:00')
  const [end2, setEnd2] = useState(request?.end2 ?? '21:30')
  const [note, setNote] = useState(request?.note ?? '')
  const [error, setError] = useState('')

  const enableSplit = () => {
    // よくある形（朝＋夕方）を初期値に
    if (!request?.start2) {
      setStart('06:30')
      setEnd('09:00')
    }
    setSplit(true)
  }

  const save = () => {
    const n = note.trim() || undefined
    if (kind === 'unavailable') return onSave({ kind, note: n })
    if (start === end || (split && start2 === end2)) return setError('開始と終了が同じ時間です')
    if (split && start2 < end && start2 >= start) return setError('2回目は1回目が終わってからの時間にしてください')
    onSave(split ? { kind, start, end, start2, end2, note: n } : { kind, start, end, note: n })
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3>{formatDateJa(date)} の希望</h3>
        <div className="row seg">
          <button className={kind === 'available' ? '' : 'secondary'} onClick={() => setKind('available')}>
            出勤できる
          </button>
          <button className={kind === 'unavailable' ? 'danger' : 'secondary'} onClick={() => setKind('unavailable')}>
            出勤できない
          </button>
        </div>
        {kind === 'available' && (
          <>
            <div className="req-range">
              {split && <div className="req-range-label">1回目（午前など）</div>}
              <div className="row">
                <label>
                  開始
                  <input type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="1回目の開始" />
                </label>
                <label>
                  終了
                  <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="1回目の終了" />
                </label>
              </div>
            </div>
            {split ? (
              <div className="req-range second">
                <div className="req-range-label">
                  2回目（午後など）
                  <button className="link danger" onClick={() => setSplit(false)}>
                    消す
                  </button>
                </div>
                <div className="row">
                  <label>
                    開始
                    <input type="time" value={start2} onChange={(e) => setStart2(e.target.value)} aria-label="2回目の開始" />
                  </label>
                  <label>
                    終了
                    <input type="time" value={end2} onChange={(e) => setEnd2(e.target.value)} aria-label="2回目の終了" />
                  </label>
                </div>
              </div>
            ) : (
              <button className="link add-split" onClick={enableSplit}>
                ＋ 午前と午後に分けて入る（1日2回）
              </button>
            )}
          </>
        )}
        <label className="block">
          メモ（任意）
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：昼は用事があります" />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row end">
          {onDelete && (
            <button className="danger" onClick={onDelete}>
              取り消し
            </button>
          )}
          <button className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button onClick={save}>保存</button>
        </div>
      </div>
    </div>
  )
}
