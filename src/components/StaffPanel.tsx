import { useState } from 'react'
import type { Staff } from '../types'

const COLORS = ['#4f8cff', '#ff7a59', '#2bb673', '#b56cff', '#f5b700', '#ff5c8a', '#14b8c4']

type Props = {
  staff: Staff[]
  onAdd: (s: Staff) => void
  onRemove: (id: string) => void
}

export function StaffPanel({ staff, onAdd, onRemove }: Props) {
  const [name, setName] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    onAdd({
      id: crypto.randomUUID(),
      name: trimmed,
      color: COLORS[staff.length % COLORS.length],
    })
    setName('')
  }

  return (
    <section className="panel">
      <h2>スタッフ</h2>
      <form onSubmit={submit} className="row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="名前を入力"
          aria-label="スタッフ名"
        />
        <button type="submit">追加</button>
      </form>
      {staff.length === 0 ? (
        <p className="muted">まだスタッフがいません。</p>
      ) : (
        <ul className="staff-list">
          {staff.map((s) => (
            <li key={s.id}>
              <span className="dot" style={{ background: s.color }} />
              {s.name}
              <button
                className="link danger"
                onClick={() => {
                  if (confirm(`${s.name} を削除しますか？（シフトも削除されます）`)) onRemove(s.id)
                }}
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
