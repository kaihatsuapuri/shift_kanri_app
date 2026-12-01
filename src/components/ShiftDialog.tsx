import { useState } from 'react'
import type { Shift, ShiftRequest, Staff } from '../types'
import { formatDateJa, formatRange, formatRequestTimes, parseRange } from '../lib/date'
import { DUTIES } from '../../shared/duties.js'
import { POSITIONS } from '../../shared/positions.js'

type Props = {
  staff: Staff
  date: string
  shifts: Shift[]
  request?: ShiftRequest
  onSave: (next: Shift[]) => void
  onClose: () => void
  /** 担当（色丸）を変えられるのは店長だけ */
  canEditDuties?: boolean
}

type Row = { id: string; text: string; duties: string[]; position?: string }

const MAX_PER_DAY = 2

/** 1人1日のシフト（最大2回）をまとめて編集 */
export function ShiftDialog({ staff, date, shifts, request, onSave, onClose, canEditDuties = true }: Props) {
  // 新規作成時は、本人の希望（午前＋午後の2回分も）を初期値にする
  const fromRequest: Row[] =
    request?.kind === 'available'
      ? [
          [request.start, request.end],
          [request.start2, request.end2],
        ]
          .filter((t): t is [string, string] => Boolean(t[0] && t[1]))
          .map(([st, en]) => ({ id: crypto.randomUUID(), text: formatRange(st, en), duties: [] }))
      : []
  const initial: Row[] = shifts.length
    ? [...shifts]
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((s) => ({ id: s.id, text: formatRange(s.start, s.end), duties: s.duties, position: s.position }))
    : fromRequest.length
      ? fromRequest
      : [{ id: crypto.randomUUID(), text: '', duties: [] }]
  const [rows, setRows] = useState<Row[]>(initial)
  const [error, setError] = useState('')

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  const save = () => {
    const next: Shift[] = []
    for (const r of rows) {
      if (!r.text.trim()) continue // 空欄は削除扱い
      const range = parseRange(r.text)
      if (!range) {
        setError(`「${r.text}」は読み取れません。例：6.5-14、9-17.5、8:30-14`)
        return
      }
      next.push({ id: r.id, staffId: staff.id, date, ...range, duties: r.duties, position: r.position })
    }
    onSave(next)
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <form
        className="dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        role="dialog"
        aria-modal="true"
      >
        <h3>
          {staff.name} ・ {formatDateJa(date)}
        </h3>
        {request && (
          <p className={`req-info ${request.kind === 'available' ? 'ok' : 'ng'}`}>
            本人の希望：
            {request.kind === 'available' ? `○ ${formatRequestTimes(request)}` : '× 出勤できない'}
            {request.note && `（${request.note}）`}
          </p>
        )}

        {rows.map((r, i) => (
          <div key={r.id} className="shift-row">
            <label className="block">
              {rows.length > 1 ? `${i + 1}回目の時間` : '時間'}
              <div className="row nowrap">
                <input
                  value={r.text}
                  onChange={(e) => update(i, { text: e.target.value })}
                  placeholder="例 6.5-14"
                  inputMode="decimal"
                  autoFocus={i === 0}
                  aria-label={`${i + 1}回目の時間`}
                />
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="link danger"
                    onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}
                  >
                    消す
                  </button>
                )}
              </div>
            </label>
            {canEditDuties && (
              <div className="row pos-pick">
                <span className="muted small">ポジション</span>
                {[{ id: '', label: '未指定', color: 'var(--muted)' }, ...POSITIONS].map((p) => (
                  <button
                    type="button"
                    key={p.id || 'none'}
                    className={`pos-btn ${(r.position ?? '') === p.id ? 'on' : ''}`}
                    style={{ '--pos': p.color } as React.CSSProperties}
                    onClick={() => update(i, { position: p.id || undefined })}
                    aria-pressed={(r.position ?? '') === p.id}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            <div className="duties">
              {!canEditDuties &&
                r.duties.map((id) => {
                  const d = DUTIES.find((x) => x.id === id)
                  return d ? (
                    <span key={id} className="duty-toggle on readonly" style={{ '--duty': d.color } as React.CSSProperties}>
                      <span className="duty-ring" />
                      {d.label}
                    </span>
                  ) : null
                })}
              {canEditDuties && DUTIES.map((d) => {
                const on = r.duties.includes(d.id)
                return (
                  <button
                    type="button"
                    key={d.id}
                    className={`duty-toggle ${on ? 'on' : ''}`}
                    style={{ '--duty': d.color } as React.CSSProperties}
                    aria-pressed={on}
                    onClick={() =>
                      update(i, { duties: on ? r.duties.filter((x) => x !== d.id) : [...r.duties, d.id] })
                    }
                  >
                    <span className="duty-ring" />
                    {d.label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}

        {canEditDuties && shifts.some((x) => x.reasons?.length) && (
          <details className="ai-reason">
            <summary>✨ AIがこの時間に配置した理由</summary>
            {shifts
              .filter((x) => x.reasons?.length)
              .map((x) => (
                <ol key={x.id}>
                  {x.reasons!.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ol>
              ))}
          </details>
        )}

        {rows.length < MAX_PER_DAY && (
          <button
            type="button"
            className="link"
            onClick={() => setRows((rs) => [...rs, { id: crypto.randomUUID(), text: '', duties: [] }])}
          >
            ＋ この日にもう1回入る（中抜け）
          </button>
        )}

        <p className="muted small">時間は「6.5-14」（6.5 = 6:30）や「8:30-14」の形で入力。空欄にして保存すると削除されます。</p>
        {error && <p className="error">{error}</p>}

        <div className="row end">
          {shifts.length > 0 && (
            <button type="button" className="danger" onClick={() => onSave([])}>
              この日のシフトを削除
            </button>
          )}
          <button type="button" className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit">保存</button>
        </div>
      </form>
    </div>
  )
}
