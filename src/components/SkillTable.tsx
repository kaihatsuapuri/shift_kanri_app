import type { AppData } from '../lib/store'
import { POSITIONS, SKILL_MAX } from '../../shared/positions.js'

const LEVELS = Array.from({ length: SKILL_MAX }, (_, i) => i + 1)

/** 店長用：スタッフごとに キッチン・ドリンク・ホール のスキルを10段階で付ける */
export function SkillTable({ data }: { data: AppData }) {
  if (data.staff.length === 0) return null

  // ポジションごとの平均（チーム全体の層の厚さの目安）
  const avg = (pos: string) => {
    const vals = data.staff.map((s) => s.skills?.[pos]).filter((v): v is number => typeof v === 'number')
    return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : '－'
  }

  return (
    <section className="panel skills">
      <h2>ポジションのスキル（10段階）</h2>
      <p className="muted small">
        1＝まだ入れない 〜 10＝一人で任せられる。店長だけが見られます（スタッフの画面には表示されません）。
      </p>
      <div className="table-wrap">
        <table className="skill-table">
          <thead>
            <tr>
              <th>名前</th>
              {POSITIONS.map((p) => (
                <th key={p.id} style={{ color: p.color }}>
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.id}>
                <th scope="row">
                  {s.name}
                  {s.kind === 'employee' && <span className="muted small"> 社員</span>}
                </th>
                {POSITIONS.map((p) => {
                  const v = s.skills?.[p.id]
                  return (
                    <td key={p.id}>
                      <div className="skill-cell" style={{ '--pos': p.color } as React.CSSProperties}>
                        <select
                          value={v ?? ''}
                          onChange={(e) => data.setSkill(s.id, p.id, e.target.value ? Number(e.target.value) : null)}
                          aria-label={`${s.name} の${p.label}`}
                        >
                          <option value="">－</option>
                          {LEVELS.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                        <span className="skill-bar" aria-hidden="true">
                          <span style={{ width: `${((v ?? 0) / SKILL_MAX) * 100}%` }} />
                        </span>
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">平均</th>
              {POSITIONS.map((p) => (
                <td key={p.id}>{avg(p.id)}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}
