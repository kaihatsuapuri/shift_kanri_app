import { useState } from 'react'
import { api } from '../lib/api'

type Props = {
  /** true なら初回セットアップ（店長アカウント作成）画面 */
  setup: boolean
  onDone: () => void
}

type Mode = 'login' | 'register' | 'registered'

export function AuthScreen({ setup, onDone }: Props) {
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const register = !setup && mode === 'register'
  const askName = setup || register

  const switchMode = (m: Mode) => {
    setMode(m)
    setError('')
    setPassword('')
    setPassword2('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (register && password !== password2) return setError('確認用のパスワードが一致しません')
    setBusy(true)
    try {
      if (setup) {
        await api('POST', '/setup', { name, loginId, password })
        onDone()
      } else if (register) {
        await api('POST', '/register', { name, loginId, password })
        switchMode('registered')
      } else {
        await api('POST', '/login', { loginId, password })
        onDone()
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'registered') {
    return (
      <div className="auth">
        <div className="panel auth-card">
          <h1>登録しました</h1>
          <p>
            {name} さん（管理番号 <b>{loginId}</b>）の登録を受け付けました。
          </p>
          <p className="muted">店長が承認すると、この管理番号とパスワードでログインできるようになります。</p>
          <button onClick={() => switchMode('login')}>ログイン画面へ</button>
        </div>
      </div>
    )
  }

  return (
    <div className="auth">
      <form className="panel auth-card" onSubmit={submit}>
        <h1>{register ? 'スタッフ登録' : 'シフト管理'}</h1>
        {setup && (
          <p className="muted">
            はじめに店長のアカウントを作成してください。管理番号は自由に決められます（例：0001）。
          </p>
        )}
        {register && (
          <p className="muted small">
            名前・管理番号・パスワードを入力してください。管理番号は店長から聞いた番号を入れてください。登録後、店長が承認するとログインできます。
          </p>
        )}
        {askName && (
          <label className="block">
            名前
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={50} />
          </label>
        )}
        <label className="block">
          管理番号
          <input
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            placeholder="例：0001"
            autoComplete="username"
            autoCapitalize="none"
            required
            maxLength={20}
          />
        </label>
        <label className="block">
          パスワード{askName && '（8文字以上）'}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={askName ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {register && (
          <label className="block">
            パスワード（確認）
            <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" required />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {setup ? '店長アカウントを作成' : register ? '登録する' : 'ログイン'}
        </button>
        {!setup && (
          <button type="button" className="link auth-switch" onClick={() => switchMode(register ? 'login' : 'register')}>
            {register ? '← ログインに戻る' : 'はじめての方（スタッフ登録）'}
          </button>
        )}
      </form>
    </div>
  )
}
