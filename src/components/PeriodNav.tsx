import type { ReactNode } from 'react'

type Props = {
  label: ReactNode
  onPrev: () => void
  onNext: () => void
  prevLabel?: string
  nextLabel?: string
  /** 「今週」「今月」に戻る（今を表示中なら出さない） */
  onToday?: () => void
  todayLabel?: string
  badge?: ReactNode
  /** 右側のボタン（Excel・印刷など） */
  actions?: ReactNode
}

/** 週・月の移動（スマホでも1行に収まるように） */
export function PeriodNav({ label, onPrev, onNext, prevLabel = '前へ', nextLabel = '次へ', onToday, todayLabel = '今週', badge, actions }: Props) {
  return (
    <div className="pnav no-print">
      <div className="pnav-main">
        <button className="pnav-arrow" onClick={onPrev} aria-label={prevLabel} title={prevLabel}>
          ‹
        </button>
        <div className="pnav-label">
          <span className="pnav-text">{label}</span>
          {badge}
        </div>
        <button className="pnav-arrow" onClick={onNext} aria-label={nextLabel} title={nextLabel}>
          ›
        </button>
        {onToday && (
          <button className="pnav-today" onClick={onToday}>
            {todayLabel}
          </button>
        )}
      </div>
      {actions && <div className="pnav-actions">{actions}</div>}
    </div>
  )
}
