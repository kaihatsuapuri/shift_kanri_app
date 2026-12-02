import type { Shift, ShiftRequest, Staff } from '../types'
import { formatDateJa, formatRange, formatRequestTimes } from '../lib/date'

export type Clip = { name: string; ranges: { start: string; end: string; position?: string }[] }

type Props = {
  staff: Staff
  date: string
  shifts: Shift[]
  request?: ShiftRequest
  slashed: boolean
  clip: Clip | null
  onEdit: () => void
  onToggleSlash: () => void
  onCopy: () => void
  onPaste: () => void
  onDelete: () => void
  onClose: () => void
}

/** マスを長押ししたときの詳細メニュー（スマホでは下から出る） */
export function CellMenu(p: Props) {
  const clipText = p.clip?.ranges.map((r) => formatRange(r.start, r.end)).join(' / ')
  return (
    <div className="backdrop sheet-menu-backdrop" onClick={p.onClose}>
      <div className="cell-menu" role="menu" aria-label="マスのメニュー" onClick={(e) => e.stopPropagation()}>
        <div className="cell-menu-head">
          <strong>
            {p.staff.name} ・ {formatDateJa(p.date)}
          </strong>
          <div className="muted small">
            {p.shifts.length ? p.shifts.map((s) => formatRange(s.start, s.end)).join(' / ') : !p.slashed && 'シフトなし'}
            {p.slashed && '休み（斜線）'}
          </div>
          {p.request && (
            <div className={`small ${p.request.kind === 'available' ? 'ok-text' : 'ng-text'}`}>
              本人の希望：{p.request.kind === 'available' ? `○ ${formatRequestTimes(p.request)}` : '× 出勤できない'}
              {p.request.note && `（${p.request.note}）`}
            </div>
          )}
        </div>
        <button role="menuitem" onClick={p.onEdit}>
          ✏️ {p.slashed ? '斜線を外して勤務時間を入力' : '勤務時間を入力・編集'}
        </button>
        <button role="menuitem" onClick={p.onToggleSlash}>
          ⟋ {p.slashed ? '斜線を外す（休みをやめる）' : p.shifts.length ? 'シフトを消して休み（斜線）にする' : '休み（斜線）にする'}
        </button>
        {p.shifts.length > 0 && (
          <button role="menuitem" onClick={p.onCopy}>
            📋 この時間をコピー
          </button>
        )}
        {p.clip && !p.slashed && (
          <button role="menuitem" onClick={p.onPaste}>
            📥 貼り付け（{clipText}）
          </button>
        )}
        {p.shifts.length > 0 && (
          <button role="menuitem" className="danger-text" onClick={p.onDelete}>
            🗑 この日のシフトを削除
          </button>
        )}
        <button role="menuitem" className="cancel" onClick={p.onClose}>
          閉じる
        </button>
      </div>
    </div>
  )
}
