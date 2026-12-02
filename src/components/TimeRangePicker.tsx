import { useRef } from 'react'

export type Range = { start: string; end: string }
export type Preset = { label: string; start: string; end: string; hint?: string }

type Props = {
  value: Range | null
  onChange: (r: Range) => void
  /** 営業時間（バーの両端） */
  open?: string
  close?: string
  presets?: Preset[]
  /** 読み上げ用の名前（例：1回目の時間） */
  label?: string
}

const STEP = 30
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
const dec = (m: number) => String(Math.round((m / 60) * 100) / 100)

/**
 * 時間を指で決める部品
 * - バーの上の ● をドラッグ（30分刻み）／バーをタップすると近い方の ● が動く
 * - よく使う時間をワンタップ
 * - 開始・終了それぞれ −30分／＋30分
 */
export function TimeRangePicker({ value, onChange, open = '06:30', close = '21:30', presets = [], label = '時間' }: Props) {
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<'start' | 'end' | null>(null)
  const lo = toMin(open)
  const hi = Math.max(toMin(close), lo + 60)
  const s = value ? toMin(value.start) : null
  let e = value ? toMin(value.end) : null
  if (s !== null && e !== null && e <= s) e += 1440

  const set = (ns: number, ne: number) => {
    ns = Math.max(lo, Math.min(ns, hi - STEP))
    ne = Math.max(ns + STEP, Math.min(ne, hi))
    onChange({ start: fromMin(ns), end: fromMin(ne % 1440) })
  }

  const minuteAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    return lo + Math.round((ratio * (hi - lo)) / STEP) * STEP
  }

  const onPointerDown = (ev: React.PointerEvent) => {
    const m = minuteAt(ev.clientX)
    if (s === null || e === null) {
      // まだ時間がない：タップした所から4時間
      set(m, m + 240)
      return
    }
    drag.current = Math.abs(m - s) <= Math.abs(m - e) ? 'start' : 'end'
    ;(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
    if (drag.current === 'start') set(m, e)
    else set(s, m)
  }
  const onPointerMove = (ev: React.PointerEvent) => {
    if (!drag.current || s === null || e === null) return
    const m = minuteAt(ev.clientX)
    if (drag.current === 'start') set(Math.min(m, e - STEP), e)
    else set(s, Math.max(m, s + STEP))
  }
  const onPointerUp = () => (drag.current = null)

  const pct = (m: number) => `${((m - lo) / (hi - lo)) * 100}%`
  const hours: number[] = []
  for (let h = Math.ceil(lo / 60); h * 60 <= hi; h++) hours.push(h)

  const keyMove = (which: 'start' | 'end') => (ev: React.KeyboardEvent) => {
    if (s === null || e === null) return
    const d = ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -STEP : ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? STEP : 0
    if (!d) return
    ev.preventDefault()
    if (which === 'start') set(Math.min(s + d, e - STEP), e)
    else set(s, Math.max(e + d, s + STEP))
  }

  return (
    <div className="trp">
      <div className="trp-display" aria-live="polite">
        {s !== null && e !== null ? (
          <>
            <span className="trp-time">{clock(s)}</span>
            <span className="trp-sep">〜</span>
            <span className="trp-time">{clock(e % 1440 === 0 && e >= 1440 ? 1440 : e)}</span>
            <span className="trp-len">
              {dec(e - s)}時間・{dec(s)}-{dec(e)}
            </span>
          </>
        ) : (
          <span className="muted">下のバーをタップするか、よく使う時間を選んでください</span>
        )}
      </div>

      <div
        className="trp-track"
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="trp-rail" />
        {hours.map((h) => (
          <div key={h} className={`trp-tick ${h % 3 === 0 ? 'major' : ''}`} style={{ left: pct(h * 60) }}>
            {h % 3 === 0 || hours.length <= 8 ? <span>{h}</span> : null}
          </div>
        ))}
        {s !== null && e !== null && (
          <>
            <div className="trp-fill" style={{ left: pct(s), width: `calc(${pct(e)} - ${pct(s)})` }} />
            <div
              className="trp-thumb"
              style={{ left: pct(s) }}
              role="slider"
              tabIndex={0}
              aria-label={`${label}の開始`}
              aria-valuemin={lo}
              aria-valuemax={hi}
              aria-valuenow={s}
              aria-valuetext={clock(s)}
              onKeyDown={keyMove('start')}
            />
            <div
              className="trp-thumb"
              style={{ left: pct(e) }}
              role="slider"
              tabIndex={0}
              aria-label={`${label}の終了`}
              aria-valuemin={lo}
              aria-valuemax={hi}
              aria-valuenow={e}
              aria-valuetext={clock(e)}
              onKeyDown={keyMove('end')}
            />
          </>
        )}
      </div>

      {s !== null && e !== null && (
        <div className="trp-steps">
          <div className="trp-step">
            <span className="muted small">開始</span>
            <button type="button" onClick={() => set(s - STEP, e)} disabled={s <= lo} aria-label="開始を30分早く">
              −30分
            </button>
            <button type="button" onClick={() => set(s + STEP, e)} disabled={s + STEP >= e} aria-label="開始を30分遅く">
              ＋30分
            </button>
          </div>
          <div className="trp-step">
            <span className="muted small">終了</span>
            <button type="button" onClick={() => set(s, e - STEP)} disabled={e - STEP <= s} aria-label="終了を30分早く">
              −30分
            </button>
            <button type="button" onClick={() => set(s, e + STEP)} disabled={e >= hi} aria-label="終了を30分遅く">
              ＋30分
            </button>
          </div>
        </div>
      )}

      {presets.length > 0 && (
        <div className="trp-presets" aria-label="よく使う時間">
          {presets.map((p) => {
            const on = value && value.start === p.start && value.end === p.end
            return (
              <button
                type="button"
                key={p.label + p.start}
                className={`trp-preset ${on ? 'on' : ''}`}
                onClick={() => onChange({ start: p.start, end: p.end })}
                aria-pressed={!!on}
                title={p.hint}
              >
                {p.label}
                {p.hint && <span className="trp-hint">{p.hint}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
