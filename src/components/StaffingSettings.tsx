import { useState } from 'react'
import type { AppData } from '../lib/store'
import { POSITIONS, SKILL_MAX } from '../../shared/positions.js'
import { DEFAULT_SETTINGS, needTimeline, normalizeSettings, type Settings } from '../../shared/scheduler.js'

type Peak = Settings['peaks'][number]

const DAYS_LABEL: Record<Peak['days'], string> = { all: '毎日', weekday: '平日だけ', busy: '土日祝だけ' }

/** 管理者画面「人数・ピーク設定」：時間帯ごとの人数、ピーク時間帯、AIの基準 */
export function StaffingSettings({ data }: { data: AppData }) {
  const [draft, setDraft] = useState<Settings | null>(null)
  const s = draft ?? normalizeSettings(data.settings)
  const dirty = draft !== null
  const set = (patch: Partial<Settings>) => setDraft({ ...s, ...patch })

  const setBand = (i: number, patch: Partial<Settings['bands'][number]>) =>
    set({ bands: s.bands.map((b, k) => (k === i ? { ...b, ...patch } : b)) })
  const setPeak = (i: number, patch: Partial<Peak>) => set({ peaks: s.peaks.map((p, k) => (k === i ? { ...p, ...patch } : p)) })

  const save = async () => {
    if (await data.saveSettings(s)) setDraft(null)
  }

  return (
    <div className="staffing">
      <div className={`save-bar ${dirty ? 'dirty' : ''}`}>
        <span>{dirty ? '変更があります（まだ保存していません）' : '人数とピークの設定。変更すると下のグラフにすぐ反映されます。'}</span>
        <span className="grow" />
        {dirty && (
          <button className="secondary" onClick={() => setDraft(null)}>
            元に戻す
          </button>
        )}
        <button onClick={save} disabled={!dirty}>
          保存
        </button>
      </div>

      {/* 1. グラフ */}
      <section className="st-section">
        <h3>時間ごとの必要人数</h3>
        <p className="muted small">時間帯の基本人数に、ピーク時間帯の追加人数を足したものです。AIはこの人数を目標にシフトを作ります。</p>
        <NeedCharts settings={s} />
      </section>

      {/* 2. ピーク */}
      <section className="st-section">
        <div className="row">
          <h3>ピーク時間帯</h3>
          <span className="grow" />
          <button
            className="secondary"
            onClick={() =>
              set({
                peaks: [
                  ...s.peaks,
                  {
                    id: `peak-${Date.now()}`,
                    label: 'ピーク',
                    start: '15:00',
                    end: '16:00',
                    days: 'all',
                    extra: Object.fromEntries(POSITIONS.map((p) => [p.id, p.id === 'hall' ? 1 : 0])),
                  },
                ],
              })
            }
            disabled={s.peaks.length >= 10}
          >
            ＋ ピークを追加
          </button>
        </div>
        <p className="muted small">
          忙しい時間を登録すると、その時間だけ人数を上乗せし、評価の高い人（特にベテラン）を優先して配置します。
        </p>
        {s.peaks.length === 0 && <p className="muted">ピーク時間帯はありません。</p>}
        <div className="peak-list">
          {s.peaks.map((pk, i) => (
            <div key={pk.id} className="peak-card">
              <div className="row">
                <input
                  className="peak-name"
                  value={pk.label}
                  onChange={(e) => setPeak(i, { label: e.target.value })}
                  aria-label="ピークの名前"
                  maxLength={12}
                />
                <span className="muted small">ピーク</span>
                <span className="grow" />
                <button className="link danger" onClick={() => set({ peaks: s.peaks.filter((_, k) => k !== i) })}>
                  削除
                </button>
              </div>
              <div className="row">
                <input type="time" value={pk.start} onChange={(e) => setPeak(i, { start: e.target.value })} aria-label={`${pk.label}の開始`} />
                〜
                <input type="time" value={pk.end} onChange={(e) => setPeak(i, { end: e.target.value })} aria-label={`${pk.label}の終了`} />
                <select value={pk.days} onChange={(e) => setPeak(i, { days: e.target.value as Peak['days'] })} aria-label={`${pk.label}の曜日`}>
                  {Object.entries(DAYS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="extra-grid">
                <span className="muted small">追加する人数</span>
                {POSITIONS.map((p) => (
                  <Stepper
                    key={p.id}
                    label={p.label}
                    color={p.color}
                    value={pk.extra[p.id] ?? 0}
                    prefix="+"
                    onChange={(v) => setPeak(i, { extra: { ...pk.extra, [p.id]: v } })}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 時間帯ごとの基本人数 */}
      <section className="st-section">
        <h3>時間帯ごとの基本人数</h3>
        <p className="muted small">キッチン・ドリンク・ホール・裏（在庫）の人数を、平日と土日祝で別々に決めます。祝日は自動で土日祝の人数になります。</p>
        <div className="band-list">
          {s.bands.map((b, i) => (
            <div key={b.id} className="band-card">
              <div className="row">
                <input className="peak-name" value={b.label} onChange={(e) => setBand(i, { label: e.target.value })} aria-label="時間帯の名前" maxLength={10} />
                <input type="time" value={b.start} onChange={(e) => setBand(i, { start: e.target.value })} aria-label={`${b.label}の開始`} />
                〜
                <input type="time" value={b.end} onChange={(e) => setBand(i, { end: e.target.value })} aria-label={`${b.label}の終了`} />
                <label className="check inline">
                  <input type="checkbox" checked={b.peak} onChange={(e) => setBand(i, { peak: e.target.checked })} />
                  時間帯全体をピーク扱い
                </label>
              </div>
              <table className="count-table">
                <thead>
                  <tr>
                    <th />
                    {POSITIONS.map((p) => (
                      <th key={p.id}>
                        <span className="pos-dot" style={{ background: p.color }} />
                        <span className="lbl-long">{p.label}</span>
                        <span className="lbl-short">{p.short}</span>
                      </th>
                    ))}
                    <th className="col-total">合計</th>
                  </tr>
                </thead>
                <tbody>
                  {(['weekday', 'busy'] as const).map((w) => (
                    <tr key={w} className={w === 'busy' ? 'busy-row' : ''}>
                      <th scope="row">{w === 'busy' ? '土日祝' : '平日'}</th>
                      {POSITIONS.map((p) => (
                        <td key={p.id}>
                          <Stepper
                            label={`${b.label} ${w === 'busy' ? '土日祝' : '平日'} ${p.label}`}
                            hideLabel
                            value={b[w][p.id] ?? 0}
                            onChange={(v) => setBand(i, { [w]: { ...b[w], [p.id]: v } })}
                          />
                        </td>
                      ))}
                      <td className="total col-total">{POSITIONS.reduce((n, p) => n + (b[w][p.id] ?? 0), 0)}人</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      {/* 4. 営業時間・AIの基準 */}
      <section className="st-section">
        <h3>営業時間・AIの基準</h3>
        <div className="row wrap-gap">
          <label>
            開店
            <input type="time" value={s.open} onChange={(e) => set({ open: e.target.value })} />
          </label>
          <label>
            閉店
            <input type="time" value={s.close} onChange={(e) => set({ close: e.target.value })} />
          </label>
          <SkillSelect label="一人前（以上）" value={s.minSkill} onChange={(v) => set({ minSkill: v })} />
          <SkillSelect label="ベテラン（以上）" value={s.veteranSkill} onChange={(v) => set({ veteranSkill: v })} />
          <SkillSelect label="新人でも入れる（以上）" value={s.traineeMinSkill} onChange={(v) => set({ traineeMinSkill: v })} />
          <label>
            週の上限（時間）
            <input type="number" min={1} max={80} value={s.maxWeeklyHours} onChange={(e) => set({ maxWeeklyHours: Number(e.target.value) })} />
          </label>
          <label>
            1回の最短（時間）
            <input type="number" min={1} max={12} step={0.5} value={s.minShiftHours} onChange={(e) => set({ minShiftHours: Number(e.target.value) })} />
          </label>
          <label>
            1回の最長（時間）
            <input type="number" min={1} max={16} step={0.5} value={s.maxShiftHours} onChange={(e) => set({ maxShiftHours: Number(e.target.value) })} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.includeNoRequest} onChange={(e) => set({ includeNoRequest: e.target.checked })} />
          シフト希望を出していないアルバイトも候補にする（社員は希望がなくても候補になります）
        </label>
        <label className="check">
          <input type="checkbox" checked={s.usePatterns} onChange={(e) => set({ usePatterns: e.target.checked })} />
          過去のシフトから学習したパターン（いつもの曜日・時間）を使う。学習する期間：
          <input
            type="number"
            min={1}
            max={52}
            value={s.patternWeeks}
            onChange={(e) => set({ patternWeeks: Number(e.target.value) })}
            className="w-num"
            aria-label="学習する期間（週）"
          />
          週
        </label>
        <label className="check">
          <input type="checkbox" checked={s.unskilledAsCapable} onChange={(e) => set({ unskilledAsCapable: e.target.checked })} />
          スキルをまだ付けていない人は、全ポジション「一人前」として候補にする
        </label>
        <div className="row break-rule">
          <span className="small">休憩：</span>
          {s.breaks.map((b, i) => (
            <span key={i} className="row nowrap">
              <input
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={b.hours}
                className="w-num"
                onChange={(e) => set({ breaks: s.breaks.map((x, k) => (k === i ? { ...x, hours: Number(e.target.value) } : x)) })}
                aria-label="休憩の条件（時間以上）"
              />
              時間以上の勤務は
              <input
                type="number"
                min={0}
                max={180}
                step={5}
                value={b.minutes}
                className="w-num"
                onChange={(e) => set({ breaks: s.breaks.map((x, k) => (k === i ? { ...x, minutes: Number(e.target.value) } : x)) })}
                aria-label="休憩（分）"
              />
              分を引く
              {s.breaks.length > 1 && (
                <button className="link danger" onClick={() => set({ breaks: s.breaks.filter((_, k) => k !== i) })}>
                  消す
                </button>
              )}
            </span>
          ))}
          {s.breaks.length < 3 && (
            <button className="link" onClick={() => set({ breaks: [...s.breaks, { hours: 8, minutes: 60 }] })}>
              ＋条件を追加
            </button>
          )}
        </div>
        <p className="muted small">合計・社員の週合計・月の勤務時間・Excel は、休憩を引いた「実働時間」で計算します（過去のシフト表と同じ計算）。</p>
        <button className="link" onClick={() => setDraft(normalizeSettings(DEFAULT_SETTINGS))}>
          すべて初期設定に戻す
        </button>
      </section>
    </div>
  )
}

function SkillSelect({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: SKILL_MAX }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

/** −／＋ で人数を変える（スマホでも押しやすい） */
function Stepper(p: {
  value: number
  onChange: (v: number) => void
  label: string
  hideLabel?: boolean
  color?: string
  prefix?: string
}) {
  const v = p.value
  return (
    <div className="stepper" role="group" aria-label={p.label}>
      {!p.hideLabel && (
        <span className="stepper-label">
          {p.color && <span className="pos-dot" style={{ background: p.color }} />}
          {p.label}
        </span>
      )}
      <button type="button" onClick={() => p.onChange(Math.max(0, v - 1))} disabled={v <= 0} aria-label={`${p.label}を1人減らす`}>
        −
      </button>
      <output aria-live="polite">
        {v > 0 && p.prefix}
        {v}
      </output>
      <button type="button" onClick={() => p.onChange(Math.min(20, v + 1))} aria-label={`${p.label}を1人増やす`}>
        ＋
      </button>
    </div>
  )
}

/** 平日・土日祝の「時間ごとの必要人数」を同じ目盛りで並べる */
function NeedCharts({ settings }: { settings: Settings }) {
  const weekday = needTimeline(settings, false)
  const busy = needTimeline(settings, true)
  const totalAt = (t: ReturnType<typeof needTimeline>, i: number) => POSITIONS.reduce((n, p) => n + t.need[p.id][i], 0)
  const yMax = Math.max(1, ...weekday.times.map((_, i) => totalAt(weekday, i)), ...busy.times.map((_, i) => totalAt(busy, i)))
  return (
    <>
      <div className="chart-legend" aria-label="凡例">
        {POSITIONS.map((p) => (
          <span key={p.id}>
            <span className="pos-dot" style={{ background: p.color }} />
            {p.label}
          </span>
        ))}
        <span>
          <span className="peak-swatch" />
          ピーク時間帯
        </span>
      </div>
      <NeedChart title="平日" t={weekday} yMax={yMax} />
      <NeedChart title="土日祝" t={busy} yMax={yMax} />
    </>
  )
}

function NeedChart({ title, t, yMax }: { title: string; t: ReturnType<typeof needTimeline>; yMax: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = t.times.length
  const W = 720
  const H = 190
  const L = 34
  const B = 30
  const T = 24
  const plotH = H - B - T
  const slotW = (W - L) / Math.max(1, n)
  const barW = Math.max(2, slotW - 3)
  const unit = plotH / yMax
  const step = yMax > 10 ? 4 : yMax > 5 ? 2 : 1
  const peakTotal = Math.max(...t.times.map((_, i) => POSITIONS.reduce((s, p) => s + t.need[p.id][i], 0)))

  return (
    <figure className="need-chart">
      <figcaption>
        <b>{title}</b>
        <span className="muted small">　最大 {peakTotal}人</span>
      </figcaption>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}の時間ごとの必要人数。最大${peakTotal}人`} onMouseLeave={() => setHover(null)}>
          {/* ピーク時間帯の背景 */}
          {t.peaks.map((pk, k) => (
            <g key={k}>
              <rect className="peak-bg" x={L + pk.a * slotW} y={T - 4} width={(pk.b - pk.a) * slotW} height={plotH + 4} rx={3} />
              <text className="peak-text" x={L + pk.a * slotW + 3} y={T - 8}>
                {pk.label}
              </text>
            </g>
          ))}
          {/* 目盛り */}
          {Array.from({ length: Math.floor(yMax / step) + 1 }, (_, k) => k * step).map((v) => (
            <g key={v}>
              <line className="grid" x1={L} x2={W} y1={T + plotH - v * unit} y2={T + plotH - v * unit} />
              <text className="axis" x={L - 6} y={T + plotH - v * unit + 3} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          {/* 積み上げ棒（下からキッチン・ドリンク・ホール・裏） */}
          {t.times.map((time, i) => {
            let y = T + plotH
            const x = L + i * slotW + (slotW - barW) / 2
            const segs = POSITIONS.map((p) => ({ p, v: t.need[p.id][i] })).filter((x) => x.v > 0)
            return (
              <g key={time} opacity={hover === null || hover === i ? 1 : 0.55}>
                {segs.map(({ p, v }, k) => {
                  const h = v * unit
                  y -= h
                  const top = k === segs.length - 1
                  return (
                    <rect
                      key={p.id}
                      x={x}
                      y={y + (top ? 0 : 1)}
                      width={barW}
                      height={Math.max(1, h - (top ? 0 : 2))}
                      rx={top ? 2 : 0}
                      fill={p.color}
                    />
                  )
                })}
                {time.endsWith(':00') && (
                  <text className="axis" x={L + i * slotW} y={H - 8} textAnchor="middle">
                    {Number(time.slice(0, 2))}
                  </text>
                )}
                {/* マウス・タップ用の当たり判定（棒より大きく） */}
                <rect
                  x={L + i * slotW}
                  y={T - 4}
                  width={slotW}
                  height={plotH + 4}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onTouchStart={() => setHover(i)}
                />
              </g>
            )
          })}
        </svg>
        {hover !== null && (
          <div className="chart-tip" style={{ left: `${((L + (hover + 0.5) * slotW) / W) * 100}%` }} role="status">
            <b>
              {t.times[hover]}〜{t.times[hover + 1] ?? ''}
              {t.peak[hover] && ' ピーク'}
            </b>
            {POSITIONS.map((p) => (
              <div key={p.id}>
                <span className="pos-dot" style={{ background: p.color }} />
                {p.label} {t.need[p.id][hover]}人
              </div>
            ))}
            <div className="tip-total">合計 {POSITIONS.reduce((s, p) => s + t.need[p.id][hover], 0)}人</div>
          </div>
        )}
      </div>
    </figure>
  )
}
