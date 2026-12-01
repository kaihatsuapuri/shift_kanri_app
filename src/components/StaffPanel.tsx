import { useState } from 'react'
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
    const ok = await data.addStaff({ name: name.trim(), loginId: loginId.trim(), password, kind })
    if (ok) {
      alert(`${name} さんを追加しました。\nログインID: ${loginId}\n初期パスワードを本人に伝えてください。`)
      setName('')
      setLoginId('')
      setPassword('')
    }
  }

  return (
    <div className="staff-page">
      <section className="panel">
        <h2>スタッフを追加</h2>
        <form onSubmit={submit} className="stack">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="名前（シフト表に出る名前）" aria-label="スタッフ名" required />
          <select value={kind} onChange={(e) => setKind(e.target.value as Staff['kind'])} aria-label="区分">
            <option value="part">アルバイト（シフト表の上段）</option>
            <option value="employee">社員（シフト表の下段・週合計を表示）</option>
          </select>
          <input
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            placeholder="ログインID（半角英数字）"
            aria-label="ログインID"
            autoCapitalize="none"
            required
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
                  <span className="muted small"> @{s.loginId}</span>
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
                  onClick={() => {
                    const n = prompt('名前を変更', s.name)
                    if (n && n.trim() && n !== s.name) data.updateStaff(s.id, { name: n.trim() })
                  }}
                >
                  名前変更
                </button>
                <button
                  className="link"
                  onClick={() => {
                    const pw = prompt(`${s.name} さんの新しいパスワード（8文字以上）`)
                    if (pw) data.resetStaffPassword(s.id, pw).then((ok) => ok && alert('パスワードを再設定しました'))
                  }}
                >
                  PW再設定
                </button>
                <button
                  className="link danger"
                  onClick={() => {
                    if (confirm(`${s.name} を削除しますか？（シフトと希望も削除されます）`)) data.removeStaff(s.id)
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
