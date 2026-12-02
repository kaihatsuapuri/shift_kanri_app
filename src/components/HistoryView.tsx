import { useState } from 'react'
import { confirmDialog, notify } from '../lib/ui'
import type { AppData } from '../lib/store'
import { addDays, startOfWeek, toDateKey } from '../lib/date'
import { learnPatterns, WEEKDAY_LABELS } from '../../shared/patterns.js'
import { learnStaffing, normalizeSettings } from '../../shared/scheduler.js'
import { POSITIONS } from '../../shared/positions.js'

type Preview = NonNullable<Awaited<ReturnType<AppData['previewHistory']>>>

const EXAMPLE = `週,2026-10-05
名前,月,火,水,木,金,土,日,区分
スタッフA,,6.5-14,7.5-15,,6.5-14,,6.5-14,
スタッフB,,,6.5-9,6.5-9/14-19,,,7-15,
スタッフC,6.5-14,6.5-13,6.5-12,6.5-13,6.5-12,6.5-13,6.5-13,社員
週,2026-10-12
名前,月,火,水,木,金,土,日,区分
...`

/** 店長用：過去のシフトの取り込みと、学習したパターン */
export function HistoryView({ data }: { data: AppData }) {
  return (
    <>
      <ImportCard data={data} />
      <PatternTable data={data} />
      <LearnedStaffing data={data} />
    </>
  )
}

function ImportCard({ data }: { data: AppData }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mode, setMode] = useState<'skip' | 'replace'>('skip')
  const [createMissing, setCreateMissing] = useState(true)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')

  const loadFile = async (f: File | undefined) => {
    if (!f) return
    setText(await f.text())
    setPreview(null)
    setResult('')
  }

  const check = async () => {
    setBusy(true)
    setResult('')
    setPreview(await data.previewHistory(text))
    setBusy(false)
  }

  const run = async () => {
    if (!preview) return
    setBusy(true)
    const r = await data.importHistory({ text, mode, createMissing, password: createMissing ? password : undefined })
    setBusy(false)
    if (!r) return
    setPreview(null)
    setResult(
      [
        `${r.inserted}件のシフトを取り込みました。`,
        r.skippedWeeks ? `すでにシフトがあった${r.skippedWeeks}週はそのままにしました。` : '',
        r.created.length ? `新しく登録したスタッフ：${r.created.map((c) => `${c.name}（No.${c.loginId}）`).join('、')}` : '',
        r.notImported.length ? `登録されていないため取り込まなかった人：${r.notImported.join('、')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
  }

  const total = preview?.weeks.reduce((n, w) => n + w.shifts, 0) ?? 0
  const conflict = preview?.weeks.filter((w) => w.existing > 0) ?? []

  return (
    <section className="panel learn-card">
      <h3>過去のシフトを取り込む</h3>
      <p className="muted small">
        紙や Excel で作っていたシフトを取り込むと、AI がいつものパターン（曜日・時間・人数）を学習します。
        CSV ファイル（Excel で「CSV UTF-8」として保存したもの）を選ぶか、下に貼り付けてください。
      </p>
      <div className="row">
        <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => loadFile(e.target.files?.[0])} aria-label="CSV ファイル" />
      </div>
      <textarea
        className="csv-input"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setPreview(null)
        }}
        placeholder={EXAMPLE}
        rows={8}
        aria-label="取り込むデータ"
      />
      <details className="how">
        <summary>CSV の書き方</summary>
        <ul>
          <li>
            週ごとに「<code>週,2026-10-05</code>」（その週の月曜日）の行から始めます。
          </li>
          <li>
            「<code>名前,月,火,水,木,金,土,日,区分</code>」の順に、時間を <code>6.5-14</code> の形で書きます（<code>8:30-14</code>・全角もOK）。空欄は休みです。
          </li>
          <li>
            1日2回入る日は <code>6.5-9/14-19</code> のように「/」で区切ります。「Aさん①」「Aさん②」のように行を分けても同じ人として扱います。
          </li>
          <li>最後の「区分」に「社員」と書いた人は社員として扱います（空欄はアルバイト）。</li>
          <li>名前は、アプリに登録されている名前と同じにしてください（違う場合は新しい人として登録できます）。</li>
        </ul>
      </details>
      <div className="row">
        <button onClick={check} disabled={!text.trim() || busy}>
          内容を確認
        </button>
      </div>

      {preview && (
        <div className="import-preview">
          <p>
            <b>{preview.weeks.length}週・{total}件</b>のシフトが見つかりました。
          </p>
          <ul className="week-status">
            {preview.weeks.map((w) => (
              <li key={w.weekStart}>
                <span>{w.weekStart.slice(5).replace('-', '/')}〜</span>
                <span className="muted small">{w.shifts}件</span>
                {w.existing > 0 && <span className="badge warn">すでに{w.existing}件あり</span>}
              </li>
            ))}
          </ul>
          {preview.errors.length > 0 && (
            <ul className="warn-list">
              {preview.errors.slice(0, 10).map((e, i) => (
                <li key={i}>⚠️ {e}</li>
              ))}
              {preview.errors.length > 10 && <li>…ほか{preview.errors.length - 10}件</li>}
            </ul>
          )}
          {conflict.length > 0 && (
            <div className="row">
              <span className="small">すでにシフトがある週は：</span>
              <label className="radio">
                <input type="radio" checked={mode === 'skip'} onChange={() => setMode('skip')} />
                そのままにする（取り込まない）
              </label>
              <label className="radio">
                <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                取り込んだ内容で置き換える
              </label>
            </div>
          )}
          {preview.unknown.length > 0 && (
            <div className="unknown-box">
              <p className="small">
                アプリに登録されていない名前が <b>{preview.unknown.length}人</b> います：
                {preview.unknown.map((u) => `${u.name}${u.kind === 'employee' ? '（社員）' : ''}`).join('、')}
              </p>
              <label className="check">
                <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} />
                この人たちをスタッフとして登録する（管理番号は自動で割り振り）
              </label>
              {createMissing && (
                <label className="block">
                  初期パスワード（全員共通・8文字以上。あとで各自変更できます）
                  <input value={password} onChange={(e) => setPassword(e.target.value)} />
                </label>
              )}
            </div>
          )}
          <div className="row">
            <button onClick={run} disabled={busy || (createMissing && preview.unknown.length > 0 && password.length < 8)}>
              取り込む
            </button>
          </div>
        </div>
      )}
      {result && <p className="import-result">✓ {result}</p>}
    </section>
  )
}

function PatternTable({ data }: { data: AppData }) {
  const settings = normalizeSettings(data.settings)
  const before = toDateKey(startOfWeek(new Date()))
  const patterns = learnPatterns({ shifts: data.shifts, before, weeks: settings.patternWeeks })
  const order = [1, 2, 3, 4, 5, 6, 0]
  const rows = data.staff.filter((s) => patterns.has(s.id))
  const weeks = rows.length ? patterns.get(rows[0].id)!.weeks : 0
  const from = toDateKey(addDays(startOfWeek(new Date()), -7 * settings.patternWeeks))
  const used = data.shifts.filter((x) => x.date >= from && x.date < before).map((x) => x.date).sort()
  const firstDate = used[0] ?? from
  const lastDate = used[used.length - 1] ?? before

  return (
    <section className="panel learn-card">
      <h3>学習したパターン</h3>
      {rows.length === 0 ? (
        <p className="muted">まだ学習できる過去のシフトがありません。上で取り込むか、シフト表を使っていくと自動で学習します。</p>
      ) : (
        <>
          <p className="muted small">
            {weeks}週分（{firstDate.slice(5).replace('-', '/')}〜{lastDate.slice(5).replace('-', '/')}）のシフトから学習しました。
            各曜日の「いつもの時間」と、入った回数です。色が濃いほどよく入っています。AIの提案は、このパターンに近い形を優先します。
          </p>
          <div className="table-wrap">
            <table className="pattern-table">
              <thead>
                <tr>
                  <th>名前</th>
                  {order.map((d) => (
                    <th key={d} className={`wd-${d}`}>
                      {WEEKDAY_LABELS[d]}
                    </th>
                  ))}
                  <th>週の平均</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const p = patterns.get(s.id)!
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        {s.name}
                        {s.kind === 'employee' && <span className="muted small"> 社員</span>}
                      </th>
                      {order.map((d) => {
                        const c = p.dow[d]
                        return (
                          <td
                            key={d}
                            style={c.count ? { background: `color-mix(in srgb, var(--primary) ${Math.round(8 + c.freq * 40)}%, transparent)` } : undefined}
                            title={c.count ? `${WEEKDAY_LABELS[d]}曜：${c.label}（${p.weeks}週中${c.count}回）` : undefined}
                          >
                            {c.count ? (
                              <>
                                <div>{c.label}</div>
                                <div className="muted small">
                                  {c.count}/{p.weeks}
                                </div>
                              </>
                            ) : (
                              ''
                            )}
                          </td>
                        )
                      })}
                      <td className="num">
                        {Math.round(p.avgWeekHours * 10) / 10}h
                        <div className="muted small">{Math.round(p.avgDays * 10) / 10}日</div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

function LearnedStaffing({ data }: { data: AppData }) {
  const settings = normalizeSettings(data.settings)
  const before = toDateKey(startOfWeek(new Date()))
  const from = toDateKey(addDays(startOfWeek(new Date()), -7 * settings.patternWeeks))
  const history = data.shifts.filter((s) => s.date >= from && s.date < before)
  const learned = learnStaffing({ history, settings })
  if (!learned) return null
  const sum = (c: Record<string, number>) => POSITIONS.reduce((n, p) => n + (c[p.id] ?? 0), 0)

  const apply = async () => {
    if (
      !(await confirmDialog('人数の設定を過去の実績に合わせますか？', {
        message: 'キッチン・ドリンク・ホールの分け方は、今の設定の比率で配分します。',
        ok: '合わせる',
      }))
    )
      return
    if (await data.saveSettings(learned.settings)) notify('人数の設定を更新しました。「人数・ピーク設定」で細かく直せます')
  }

  return (
    <section className="panel learn-card">
      <div className="row">
        <h3 style={{ margin: 0 }}>過去の実績の人数</h3>
        <span className="grow" />
        <button className="secondary" onClick={apply}>
          この人数を設定に反映
        </button>
      </div>
      <p className="muted small">
        過去{settings.patternWeeks}週（平日{learned.days.weekday}日・土日祝{learned.days.busy}日）に、実際に何人いたかの平均です。
      </p>
      <table className="count-table learned">
        <thead>
          <tr>
            <th>時間帯</th>
            <th>平日：今の設定 → 実績</th>
            <th>土日祝：今の設定 → 実績</th>
          </tr>
        </thead>
        <tbody>
          {settings.bands.map((b, i) => (
            <tr key={b.id}>
              <th scope="row">
                {b.label}（{b.start}〜{b.end}）
              </th>
              <td>
                {sum(b.weekday)}人 → <b>{sum(learned.settings.bands[i].weekday)}人</b>
              </td>
              <td>
                {sum(b.busy)}人 → <b>{sum(learned.settings.bands[i].busy)}人</b>
              </td>
            </tr>
          ))}
          {settings.peaks.map((pk, i) => (
            <tr key={pk.id}>
              <th scope="row">
                {pk.label}ピーク（{pk.start}〜{pk.end}）
              </th>
              <td colSpan={2}>
                追加 +{sum(pk.extra)}人 → <b>+{sum(learned.settings.peaks[i].extra)}人</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
