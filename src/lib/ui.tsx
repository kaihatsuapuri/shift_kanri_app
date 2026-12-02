import { useEffect, useRef, useState } from 'react'

// ブラウザ標準の alert / confirm / prompt の代わり（スマホでも見やすく、アプリの見た目に合う）
// 使い方：await confirmDialog('削除しますか？', { danger: true }) / await promptDialog('名前', { value }) / notify('保存しました')

type DialogReq =
  | { kind: 'confirm'; title: string; message?: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | {
      kind: 'prompt'
      title: string
      message?: string
      value: string
      placeholder?: string
      type?: string
      ok: string
      multiline?: boolean
      resolve: (v: string | null) => void
    }
  | {
      kind: 'password'
      title: string
      resolve: (v: { current: string; next: string } | null) => void
    }

type Toast = { id: number; text: string; tone: 'ok' | 'error' }

let pushDialog: ((d: DialogReq) => void) | null = null
let pushToast: ((t: Omit<Toast, 'id'>) => void) | null = null

export function confirmDialog(title: string, o: { message?: string; ok?: string; danger?: boolean } = {}) {
  return new Promise<boolean>((resolve) => {
    if (!pushDialog) return resolve(window.confirm(title))
    pushDialog({ kind: 'confirm', title, message: o.message, ok: o.ok ?? 'OK', danger: o.danger, resolve })
  })
}

export function promptDialog(
  title: string,
  o: { message?: string; value?: string; placeholder?: string; type?: string; ok?: string; multiline?: boolean } = {},
) {
  return new Promise<string | null>((resolve) => {
    if (!pushDialog) return resolve(window.prompt(title, o.value ?? ''))
    pushDialog({ kind: 'prompt', title, value: o.value ?? '', ok: o.ok ?? 'OK', ...o, resolve })
  })
}

export function passwordDialog() {
  return new Promise<{ current: string; next: string } | null>((resolve) => {
    if (!pushDialog) return resolve(null)
    pushDialog({ kind: 'password', title: 'パスワードを変更', resolve })
  })
}

/** 画面の下に数秒だけ出るお知らせ */
export function notify(text: string, tone: 'ok' | 'error' = 'ok') {
  if (pushToast) pushToast({ text, tone })
  else if (tone === 'error') window.alert(text)
}

/** App に1つだけ置く */
export function UiHost() {
  const [dialog, setDialog] = useState<DialogReq | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)

  useEffect(() => {
    pushDialog = (d) => setDialog(d)
    pushToast = (t) => {
      const id = ++seq.current
      setToasts((ts) => [...ts.slice(-2), { ...t, id }])
      setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), t.tone === 'error' ? 6000 : 3000)
    }
    return () => {
      pushDialog = null
      pushToast = null
    }
  }, [])

  return (
    <>
      {dialog && <DialogView d={dialog} close={() => setDialog(null)} />}
      <div className="toasts no-print" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-item ${t.tone}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
            onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}
          >
            {t.tone === 'ok' ? '✓ ' : '⚠ '}
            {t.text}
          </div>
        ))}
      </div>
    </>
  )
}

function DialogView({ d, close }: { d: DialogReq; close: () => void }) {
  const [value, setValue] = useState(d.kind === 'prompt' ? d.value : '')
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [next2, setNext2] = useState('')
  const [err, setErr] = useState('')

  const cancel = () => {
    if (d.kind === 'confirm') d.resolve(false)
    else d.resolve(null)
    close()
  }
  const ok = () => {
    if (d.kind === 'confirm') d.resolve(true)
    else if (d.kind === 'prompt') d.resolve(value)
    else {
      if (next.length < 8) return setErr('新しいパスワードは8文字以上にしてください')
      if (next !== next2) return setErr('確認用のパスワードが一致しません')
      d.resolve({ current: cur, next })
    }
    close()
  }

  return (
    <div className="backdrop sheet-menu-backdrop" onClick={cancel}>
      <form
        className="dialog ui-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={d.title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          ok()
        }}
        onKeyDown={(e) => e.key === 'Escape' && cancel()}
      >
        <h3>{d.title}</h3>
        {'message' in d && d.message && <p className="ui-message">{d.message}</p>}
        {d.kind === 'prompt' &&
          (d.multiline ? (
            <textarea value={value} onChange={(e) => setValue(e.target.value)} placeholder={d.placeholder} rows={3} autoFocus />
          ) : (
            <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={d.placeholder} type={d.type ?? 'text'} autoFocus />
          ))}
        {d.kind === 'password' && (
          <div className="stack">
            <label>
              今のパスワード
              <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" autoFocus required />
            </label>
            <label>
              新しいパスワード（8文字以上）
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
            </label>
            <label>
              新しいパスワード（確認）
              <input type="password" value={next2} onChange={(e) => setNext2(e.target.value)} autoComplete="new-password" required />
            </label>
            {err && <p className="error">{err}</p>}
          </div>
        )}
        <div className="row end">
          <button type="button" className="secondary" onClick={cancel}>
            キャンセル
          </button>
          <button type="submit" className={d.kind === 'confirm' && d.danger ? 'danger' : ''} autoFocus={d.kind === 'confirm'}>
            {d.kind === 'password' ? '変更する' : d.ok}
          </button>
        </div>
      </form>
    </div>
  )
}
