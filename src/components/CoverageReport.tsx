import { WEEKDAYS } from '../lib/date'
import { POSITIONS } from '../../shared/positions.js'
import { holidayName } from '../../shared/holidays.js'
import type { BandCoverage } from '../../shared/scheduler.js'

type DayCov = {
  busy: boolean
  bands: BandCoverage[]
  shortages: { band: string; position: string; lack: number }[]
  overs?: { band: string; position: string; extra: number }[]
  warnings?: string[]
}

type Props = {
  dayKeys: string[]
  coverage: Record<string, DayCov>
}

/**
 * 人員不足・過剰の警告：時間帯×ポジションごとに「配置人数 / 必要人数」を色で表示
 * 赤＝不足 / 緑＝ちょうど / 橙＝過剰
 */
export function CoverageReport({ dayKeys, coverage }: Props) {
  const first = coverage[dayKeys[0]]
  if (!first) return null
  const bands = first.bands
  let short = 0
  let over = 0
  const warnings: string[] = []
  for (const k of dayKeys) {
    const c = coverage[k]
    short += c.shortages.reduce((n, x) => n + x.lack, 0)
    over += (c.overs ?? []).reduce((n, x) => n + x.extra, 0)
    for (const w of c.warnings ?? []) warnings.push(`${md(k)} ${w}`)
  }

  return (
    <section className="coverage-report">
      <div className="row">
        <h3 className="section-title" style={{ margin: 0 }}>
          人員の過不足（時間帯ごと）
        </h3>
        <span className={short ? 'badge warn' : 'badge'}>{short ? `不足 のべ${short}人` : '不足なし'}</span>
        {over > 0 && <span className="badge over">過剰 のべ{over}人</span>}
      </div>
      <div className="table-wrap">
        <table className="cov-table">
          <thead>
            <tr>
              <th colSpan={2}>時間帯</th>
              {dayKeys.map((k) => {
                const d = toDate(k)
                const hol = holidayName(k)
                return (
                  <th key={k} className={`wd-${hol ? 0 : d.getDay()}`}>
                    {md(k)}({WEEKDAYS[d.getDay()]}){hol && <div className="hol">{hol}</div>}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {bands.map((b, bi) =>
              POSITIONS.map((p, pi) => (
                <tr key={b.id + p.id} className={pi === 0 ? 'band-start' : ''}>
                  {pi === 0 && (
                    <th rowSpan={POSITIONS.length} className="band-name">
                      {b.isPeak ? b.label.replace(/ピーク$/, '') : b.label}
                      {b.peak && <div className="peak-tag">ピーク</div>}
                      <div className="band-time">
                        {b.start}〜{b.end}
                      </div>
                    </th>
                  )}
                  <th className="pos-name" style={{ color: p.color }}>
                    {p.label}
                  </th>
                  {dayKeys.map((k) => {
                    const row = coverage[k].bands[bi]
                    if (!row.active)
                      return (
                        <td key={k} className="c-none" title="この日はこのピークの対象外">
                          対象外
                        </td>
                      )
                    const need = row.need[p.id]
                    const have = row.have[p.id]
                    const cls = have < need ? 'c-short' : have > need ? 'c-over' : need ? 'c-ok' : 'c-none'
                    return (
                      <td key={k} className={cls} title={`必要 ${need}人 / 配置 ${have}人（一番手薄な時点）`}>
                        {need || have ? (
                          <>
                            <b>{have}</b>/{need}
                            {have < need && <span className="delta">−{need - have}</span>}
                            {have > need && <span className="delta">+{have - need}</span>}
                          </>
                        ) : (
                          '－'
                        )}
                      </td>
                    )
                  })}
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        「配置/必要」。<span className="legend-chip c-short">不足</span>
        <span className="legend-chip c-ok">ちょうど</span>
        <span className="legend-chip c-over">過剰</span>
        一番足りない時点（足りていれば一番余裕のない時点）の人数です。朝・昼・夜の行はピーク以外の時間、ピークの行はピークの時間で比べます。
      </p>
      {warnings.length > 0 && (
        <ul className="warn-list">
          {warnings.map((w, i) => (
            <li key={i}>⚠️ {w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function toDate(k: string) {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}
function md(k: string) {
  const d = toDate(k)
  return `${d.getMonth() + 1}/${d.getDate()}`
}
