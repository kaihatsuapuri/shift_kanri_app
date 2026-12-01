import { useState } from 'react'
import { api } from '../lib/api'

type Props = {
  /** true なら初回セットアップ（店長アカウント作成）画面 */
  setup: boolean
  onDone: () => void
}

export function AuthScreen({ setup, onDone }: Props) {
  const [name, setName] = useState('')
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (setup) await api('POST', '/setup', { name, loginId, password })
      else await api('POST', '/login', { loginId, password })
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth">
      <form className="panel auth-card" onSubmit={submit}>
        <h1>シフト管理</h1>
        {setup && (
          <p className="muted">
            はじめに店長のアカウントを作成してください。スタッフのアカウントはログイン後に店長が作成します。
          </p>
        )}
        {setup && (
          <label className="block">
            名前
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
        )}
        <label className="block">
          ログインID
          <input
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            required
          />
        </label>
        <label className="block">
          パスワード{setup && '（8文字以上）'}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={setup ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {setup ? '店長アカウントを作成' : 'ログイン'}
        </button>
      </form>
    </div>
  )
}
