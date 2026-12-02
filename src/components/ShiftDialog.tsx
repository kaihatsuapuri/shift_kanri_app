import { useState } from 'react'
import type { Shift, ShiftRequest, Staff } from '../types'
import { formatDateJa, formatRange, formatRequestTimes, parseRange } from '../lib/date'
import { DUTIES } from '../../shared/duties.js'
import { POSITIONS } from '../../shared/positions.js'
import { TimeRangePicker, type Preset, type Range } from './TimeRangePicker'

type Props = {
  staff: Staff
  date: string
  shifts: Shift[]
  request?: ShiftRequest
  onSave: (next: Shift[]) => void
  onClose: () => void
  /** この日を休み（斜線）にする。シフトがあれば消える */
  onDayOff?: () => void
  /** 担当（色丸）・ポジションを変えられるのは店長だけ */
  canEditDuties?: boolean
  /** よく使う時間（いつもの時間が先頭） */
  presets?: Preset[]
  open?: string
  close?: string
}

type Row = { id: string; range: Range | null; duties: string[]; position?: string }

const MAX_PER_DAY = 2

/** 1人1日のシフト（最大2回）をまとめて編集 */
export function ShiftDialog({ staff, date, shifts, request, onSave, onClose, onDayOff, canEditDuties = true, presets = [], open, close }: Props) {
  // 新規作成時は、本人の希望（午前＋午後の2回分も）→ いつもの時間 の順で初期値にする
  const fromRequest: Row[] =
    request?.kind === 'available'
      ? [
          [request.start, request.end],
          [request.start2, request.end2],
        ]
          .filter((t): t is [string, string] => Boolean(t[0] && t[1]))
          .map(([st, en]) => ({ id: crypto.randomUUID(), range: { start: st, end: en }, duties: [] }))
      : []
  const habit = presets.find((p) => p.hint?.startsWith('いつも'))
  const initial: Row[] = shifts.length
    ? [...shifts]
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((s) => ({ id: s.id, range: { start: s.start, end: s.end }, duties: s.duties, position: s.position }))
    : fromRequest.length
      ? fromRequest
      : [{ id: crypto.randomUUID(), range: habit ? { start: habit.start, end: habit.end } : null, duties: [] }]
  const [rows, setRows] = useState<Row[]>(initial)
  const [typing, setTyping] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  const save = () => {
    const next: Shift[] = []
    for (const r of rows) {
      if (!r.range) continue
      next.push({ id: r.id, staffId: staff.id, date, ...r.range, duties: r.duties, position: r.position })
    }
    if (!next.length && !shifts.length) return setError('時間を選んでください')
    onSave(next)
  }

  return (
    <div className="backdrop sheet-menu-backdrop" onClick={onClose}>
      <form
        className="dialog shift-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        role="dialog"
        aria-modal="true"
        aria-label={`${staff.name} ${formatDateJa(date)} のシフト`}
      >
        <div className="dialog-head">
          <h3>
            {staff.name} ・ {formatDateJa(date)}
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        {request && (
          <p className={`req-info ${request.kind === 'available' ? 'ok' : 'ng'}`}>
            本人の希望：
            {request.kind === 'available' ? `○ ${formatRequestTimes(request)}` : '× 出勤できない'}
            {request.note && `（${request.note}）`}
          </p>
        )}

        {rows.map((r, i) => (
          <div key={r.id} className="shift-row">
            <div className="row-head">
              <span className="row-title">{rows.length > 1 ? `${i + 1}回目` : '時間'}</span>
              <span className="grow" />
              <button
                type="button"
                className="link small"
                onClick={() => setTyping((t) => (r.id in t ? (({ [r.id]: _, ...rest }) => rest)(t) : { ...t, [r.id]: r.range ? formatRange(r.range.start, r.range.end) : '' }))}
              >
                {r.id in typing ? 'バーで選ぶ' : '数字で入力'}
              </button>
              {rows.length > 1 && (
                <button type="button" className="link danger small" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>
                  この回を消す
                </button>
              )}
            </div>

            {r.id in typing ? (
              <input
                value={typing[r.id]}
                onChange={(e) => {
                  const t = e.target.value
                  setTyping((x) => ({ ...x, [r.id]: t }))
                  const p = parseRange(t)
                  if (p) update(i, { range: p })
                }}
                placeholder="例 6.5-14 / 8:30-14"
                inputMode="decimal"
                aria-label={`${i + 1}回目の時間（数字）`}
                className="typing-input"
              />
            ) : (
              <TimeRangePicker
                value={r.range}
                onChange={(range) => update(i, { range })}
                presets={presets}
                open={open}
                close={close}
                label={rows.length > 1 ? `${i + 1}回目` : '時間'}
              />
            )}

            {canEditDuties && (
              <div className="pick-group">
                <span className="pick-label">ポジション</span>
                <div className="chips">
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
              </div>
            )}
            {(canEditDuties || r.duties.length > 0) && (
              <div className="pick-group">
                <span className="pick-label">担当</span>
                <div className="chips">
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
                  {canEditDuties &&
                    DUTIES.map((d) => {
                      const on = r.duties.includes(d.id)
                      return (
                        <button
                          type="button"
                          key={d.id}
                          className={`duty-toggle ${on ? 'on' : ''}`}
                          style={{ '--duty': d.color } as React.CSSProperties}
                          data-duty={d.id}
                          aria-pressed={on}
                          onClick={() => update(i, { duties: on ? r.duties.filter((x) => x !== d.id) : [...r.duties, d.id] })}
                        >
                          <span className="duty-ring" />
                          {d.label}
                        </button>
                      )
                    })}
                </div>
              </div>
            )}
          </div>
        ))}

        {rows.length < MAX_PER_DAY && (
          <button
            type="button"
            className="link add-split"
            onClick={() => setRows((rs) => [...rs, { id: crypto.randomUUID(), range: null, duties: [] }])}
          >
            ＋ この日にもう1回入る（中抜け）
          </button>
        )}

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

        {error && <p className="error">{error}</p>}

        <div className="dialog-actions">
          {onDayOff ? (
            <button type="button" className="danger-outline" onClick={onDayOff} title="シフトを消して、斜線（休み）にします">
              休みにする
            </button>
          ) : (
            shifts.length > 0 && (
              <button type="button" className="danger-outline" onClick={() => onSave([])}>
                シフトを消す
              </button>
            )
          )}
          <span className="grow" />
          <button type="button" className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" className="primary-wide">
            保存
          </button>
        </div>
      </form>
    </div>
  )
}
