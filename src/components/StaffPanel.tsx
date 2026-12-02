import { useState } from 'react'
import { confirmDialog, notify, promptDialog } from '../lib/ui'
import type { Staff } from '../types'
import type { AppData } from '../lib/store'

const KIND_LABEL: Record<Staff['kind'], string> = { part: 'アルバイト', employee: '社員' }

/** 店長用：スタッフのアカウント管理 */
export function StaffPanel({ data }: { data: AppData }) {
  const [name, setName] = useState('')
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [kind, setKind] = useState<Staff['kind']>('part')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const assigned = await data.addStaff({ name: name.trim(), loginId: loginId.trim(), password, kind })
    if (assigned) {
      notify(`${name} さんを追加しました（管理番号 ${assigned}）。管理番号と初期パスワードを本人に伝えてください`)
      setName('')
      setLoginId('')
      setPassword('')
    }
  }

  const pending = data.pending ?? []

  return (
    <div className="staff-page">
      {pending.length > 0 && <PendingList data={data} />}
      <section className="panel add-panel">
        <h2>スタッフを追加</h2>
        <p className="muted small">
          管理番号は店長が決めて入力できます。<b>空欄なら自動で割り振ります</b>（次は {data.nextLoginId ?? '0001'}）。
          スタッフ本人がログイン画面の「はじめての方」から登録することもできます（店長の承認が必要）。
        </p>
        <form onSubmit={submit} className="stack">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="名前（シフト表に出る名前）" aria-label="スタッフ名" required />
          <select value={kind} onChange={(e) => setKind(e.target.value as Staff['kind'])} aria-label="区分">
            <option value="part">アルバイト（シフト表の上段）</option>
            <option value="employee">社員（シフト表の下段・週合計を表示）</option>
          </select>
          <input
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            placeholder={`管理番号（空欄なら自動：${data.nextLoginId ?? '0001'}）`}
            aria-label="管理番号"
            autoCapitalize="none"
          />
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="初期パスワード（8文字以上）"
            aria-label="初期パスワード"
            required
          />
          <button type="submit">追加</button>
        </form>
      </section>

      <section className="panel grow">
        <h2>スタッフ一覧（シフト表に出る順）</h2>
        {data.staff.length === 0 ? (
          <p className="muted">まだスタッフがいません。</p>
        ) : (
          <ul className="staff-list">
            {data.staff.map((s, i) => (
              <li key={s.id}>
                <span className="order-btns">
                  <button className="link" disabled={i === 0} onClick={() => data.moveStaff(s.id, 'up')} aria-label={`${s.name} を上へ`}>
                    ▲
                  </button>
                  <button
                    className="link"
                    disabled={i === data.staff.length - 1}
                    onClick={() => data.moveStaff(s.id, 'down')}
                    aria-label={`${s.name} を下へ`}
                  >
                    ▼
                  </button>
                </span>
                <span className="grow">
                  {s.name}
                  <span className="muted small"> No.{s.loginId}</span>
                </span>
                <select
                  value={s.kind}
                  onChange={(e) => data.updateStaff(s.id, { kind: e.target.value as Staff['kind'] })}
                  aria-label={`${s.name} の区分`}
                >
                  {Object.entries(KIND_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <button
                  className="link"
                  onClick={async () => {
                    const n = await promptDialog('名前を変更', { value: s.name, ok: '変更' })
                    if (n && n.trim() && n !== s.name) data.updateStaff(s.id, { name: n.trim() })
                  }}
                >
                  名前変更
                </button>
                <button
                  className="link"
                  onClick={async () => {
                    const pw = await promptDialog(`${s.name} さんのパスワードを再設定`, {
                      message: '新しいパスワード（8文字以上）を入力して、本人に伝えてください',
                      ok: '再設定',
                    })
                    if (pw && (await data.resetStaffPassword(s.id, pw))) notify('パスワードを再設定しました')
                  }}
                >
                  PW再設定
                </button>
                <button
                  className="link danger"
                  onClick={async () => {
                    if (await confirmDialog(`${s.name} さんを削除しますか？`, { message: 'シフトと希望も削除されます。元に戻せません。', ok: '削除', danger: true }))
                      data.removeStaff(s.id)
                  }}
                >
                  削除
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** 本人が登録して承認を待っている人 */
function PendingList({ data }: { data: AppData }) {
  const [kinds, setKinds] = useState<Record<string, Staff['kind']>>({})
  return (
    <section className="panel pending-panel">
      <h2>承認待ち（{data.pending!.length}人）</h2>
      <p className="muted small">スタッフ本人がログイン画面から登録しました。知っている人か確認してから承認してください。</p>
      <ul className="staff-list">
        {data.pending!.map((p) => (
          <li key={p.id}>
            <span className="grow">
              {p.name}
              <span className="muted small"> No.{p.loginId}・{p.createdAt.slice(5, 16).replace('-', '/')} 登録</span>
            </span>
            <select
              value={kinds[p.id] ?? 'part'}
              onChange={(e) => setKinds({ ...kinds, [p.id]: e.target.value as Staff['kind'] })}
              aria-label={`${p.name} の区分`}
            >
              <option value="part">アルバイト</option>
              <option value="employee">社員</option>
            </select>
            <button onClick={() => data.approveStaff(p.id, kinds[p.id] ?? 'part')}>承認</button>
            <button
              className="link danger"
              onClick={async () => {
                if (await confirmDialog(`${p.name}（No.${p.loginId}）の登録を却下しますか？`, { ok: '却下', danger: true })) data.removeStaff(p.id)
              }}
            >
              却下
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
