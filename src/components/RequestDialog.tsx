import { useState } from 'react'
import type { ShiftRequest } from '../types'
import { formatDateJa } from '../lib/date'
import { TimeRangePicker, type Preset, type Range } from './TimeRangePicker'

type Props = {
  date: string
  request?: ShiftRequest
  onSave: (r: Omit<ShiftRequest, 'id' | 'staffId' | 'date'>) => void
  onDelete?: () => void
  onClose: () => void
  presets?: Preset[]
}

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** スタッフのシフト希望（出勤できる時間 ／ できない）。1日2回（午前＋午後）にも対応 */
export function RequestDialog({ date, request, onSave, onDelete, onClose, presets = [] }: Props) {
  const [kind, setKind] = useState<ShiftRequest['kind']>(request?.kind ?? 'available')
  const [first, setFirst] = useState<Range | null>(
    request?.start && request.end ? { start: request.start, end: request.end } : presets[0] ? { start: presets[0].start, end: presets[0].end } : null,
  )
  const [second, setSecond] = useState<Range | null>(request?.start2 && request.end2 ? { start: request.start2, end: request.end2 } : null)
  const [split, setSplit] = useState(Boolean(request?.start2 && request?.end2))
  const [note, setNote] = useState(request?.note ?? '')
  const [error, setError] = useState('')

  const save = () => {
    const n = note.trim() || undefined
    if (kind === 'unavailable') return onSave({ kind, note: n })
    if (!first) return setError('出勤できる時間を選んでください')
    if (split) {
      if (!second) return setError('2回目の時間を選んでください')
      if (toMin(second.start) < toMin(first.end)) return setError('2回目は1回目が終わってからの時間にしてください')
      return onSave({ kind, ...first, start2: second.start, end2: second.end, note: n })
    }
    onSave({ kind, ...first, note: n })
  }

  return (
    <div className="backdrop sheet-menu-backdrop" onClick={onClose}>
      <div className="dialog shift-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${formatDateJa(date)} の希望`}>
        <div className="dialog-head">
          <h3>{formatDateJa(date)} の希望</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="seg-big" role="radiogroup" aria-label="出勤できるか">
          <button role="radio" aria-checked={kind === 'available'} className={kind === 'available' ? 'on ok' : ''} onClick={() => setKind('available')}>
            ○ 出勤できる
          </button>
          <button role="radio" aria-checked={kind === 'unavailable'} className={kind === 'unavailable' ? 'on ng' : ''} onClick={() => setKind('unavailable')}>
            × 出勤できない
          </button>
        </div>
        {kind === 'available' && (
          <>
            <div className="shift-row">
              <div className="row-head">
                <span className="row-title">{split ? '1回目（午前など）' : '出勤できる時間'}</span>
              </div>
              <TimeRangePicker value={first} onChange={setFirst} presets={presets} label="1回目" />
            </div>
            {split ? (
              <div className="shift-row">
                <div className="row-head">
                  <span className="row-title">2回目（午後など）</span>
                  <span className="grow" />
                  <button className="link danger small" onClick={() => setSplit(false)}>
                    この回を消す
                  </button>
                </div>
                <TimeRangePicker value={second} onChange={setSecond} presets={presets} label="2回目" />
              </div>
            ) : (
              <button
                className="link add-split"
                onClick={() => {
                  setSplit(true)
                  if (!second) setSecond({ start: '17:00', end: '21:30' })
                }}
              >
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
        <div className="dialog-actions">
          {onDelete && (
            <button className="danger-outline" onClick={onDelete}>
              希望を取り消す
            </button>
          )}
          <span className="grow" />
          <button className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button className="primary-wide" onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
