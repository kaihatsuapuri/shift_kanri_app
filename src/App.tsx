import { useCallback, useEffect, useState } from 'react'
import './App.css'
import type { Me } from './types'
import { api, ApiError } from './lib/api'
import { useAppData } from './lib/store'
import { addDays, addMonths, startOfMonth, startOfWeek, toDateKey } from './lib/date'
import { AuthScreen } from './components/AuthScreen'
import { AdminView } from './components/AdminView'
import { WeekTable } from './components/WeekTable'
import { MonthView } from './components/MonthView'
import { RequestView } from './components/RequestView'

type Auth = { state: 'loading' } | { state: 'setup' } | { state: 'login' } | { state: 'in'; me: Me }

export default function App() {
  const [auth, setAuth] = useState<Auth>({ state: 'loading' })

  const check = useCallback(async () => {
    try {
      setAuth({ state: 'in', me: await api<Me>('GET', '/me') })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        const st = await api<{ initialized: boolean }>('GET', '/status').catch(() => ({ initialized: true }))
        setAuth({ state: st.initialized ? 'login' : 'setup' })
      } else {
        setAuth({ state: 'login' })
      }
    }
  }, [])

  useEffect(() => {
    check()
  }, [check])

  if (auth.state === 'loading') return <p className="center muted">読み込み中…</p>
  if (auth.state !== 'in') return <AuthScreen setup={auth.state === 'setup'} onDone={check} />
  return <Main me={auth.me} onLogout={() => setAuth({ state: 'login' })} />
}

type Tab = 'week' | 'month' | 'requests' | 'admin'

function Main({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [toast, setToast] = useState('')
  const onError = useCallback((msg: string) => {
    setToast(msg)
    if (msg === 'ログインしてください') onLogout()
  }, [onLogout])
  const data = useAppData(onError)

  const isManager = me.role === 'manager'
  const meStaff = isManager ? undefined : data.staff.find((s) => s.id === me.id)
  const [tab, setTab] = useState<Tab>('week')
  const [today] = useState(() => toDateKey(new Date()))
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  // シフト希望は来月分を出すことが多いので、初期表示は来月
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [reqMonth, setReqMonth] = useState(() => addMonths(new Date(), 1))

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 4000)
    return () => clearTimeout(t)
  }, [toast])

  const logout = async () => {
    await api('POST', '/logout').catch(() => {})
    onLogout()
  }

  const changePassword = async () => {
    const current = prompt('今のパスワード')
    if (!current) return
    const next = prompt('新しいパスワード（8文字以上）')
    if (!next) return
    try {
      await api('POST', '/me/password', { current, next })
      alert('パスワードを変更しました')
    } catch (e) {
      setToast((e as Error).message)
    }
  }

  const tabs: [Tab, string][] = isManager
    ? [
        ['week', 'シフト表'],
        ['month', '月表示'],
        ['admin', '管理者画面'],
      ]
    : [
        ['week', 'シフト表'],
        ['month', '月表示'],
        ['requests', 'シフト希望'],
      ]

  const weekEnd = addDays(weekStart, 6)
  const ym = (d: Date) => `${d.getFullYear()}年${d.getMonth() + 1}月`

  return (
    <div className="app">
      <header className="topbar no-print">
        <h1>シフト管理</h1>
        <nav className="tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="user">
          <span>
            {me.name}
            <span className="muted small">（{isManager ? '店長' : 'スタッフ'}）</span>
          </span>
          <button className="link" onClick={changePassword}>
            PW変更
          </button>
          <button className="link" onClick={logout}>
            ログアウト
          </button>
        </div>
      </header>

      {toast && (
        <div className="toast no-print" role="alert" onClick={() => setToast('')}>
          {toast}
        </div>
      )}

      {data.loading ? (
        <p className="muted">読み込み中…</p>
      ) : tab === 'admin' && isManager ? (
        <AdminView
          data={data}
          today={today}
          weekStart={weekStart}
          setWeekStart={setWeekStart}
          onOpenSheet={() => setTab('week')}
        />
      ) : (
        <section className="panel">
          {tab === 'week' && (
            <>
              <div className="row nav no-print">
                <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, -7))}>
                  ← 前週
                </button>
                <h2>
                  {weekStart.getMonth() + 1}/{weekStart.getDate()} 〜 {weekEnd.getMonth() + 1}/{weekEnd.getDate()}
                </h2>
                {data.locks.some((l) => l.weekStart === toDateKey(weekStart)) ? (
                  <span className="badge">🔒 確定済み</span>
                ) : (
                  <span className="badge warn">未確定</span>
                )}
                <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, 7))}>
                  次週 →
                </button>
                <button className="link" onClick={() => setWeekStart(startOfWeek(new Date()))}>
                  今週
                </button>
                <span className="grow" />
                <a
                  className="btn secondary"
                  href={`api/export/week.xlsx?weekStart=${toDateKey(weekStart)}`}
                  download
                >
                  Excel
                </a>
                <button className="secondary" onClick={() => window.print()}>
                  印刷
                </button>
              </div>
              <WeekTable
                weekStart={weekStart}
                today={today}
                data={data}
                me={meStaff}
                onPrevWeek={() => setWeekStart((d) => addDays(d, -7))}
                onNextWeek={() => setWeekStart((d) => addDays(d, 7))}
              />
            </>
          )}
          {tab === 'month' && (
            <>
              <div className="row nav no-print">
                <button className="secondary" onClick={() => setMonth((d) => addMonths(d, -1))}>
                  ← 前月
                </button>
                <h2>{ym(month)}</h2>
                <button className="secondary" onClick={() => setMonth((d) => addMonths(d, 1))}>
                  次月 →
                </button>
                {isManager && (
                  <>
                    <span className="grow" />
                    <a
                      className="btn secondary"
                      href={`api/export/month.xlsx?month=${toDateKey(month).slice(0, 7)}`}
                      download
                      title="スタッフごと・日ごとの勤務時間と月の合計（給与計算用）"
                    >
                      勤務時間を Excel で
                    </a>
                  </>
                )}
              </div>
              <MonthView
                month={month}
                today={today}
                data={data}
                me={meStaff}
                onOpenWeek={(d) => {
                  setWeekStart(startOfWeek(d))
                  setTab('week')
                }}
              />
            </>
          )}
          {tab === 'requests' && !isManager && (
            <>
              <div className="row nav no-print">
                <button className="secondary" onClick={() => setReqMonth((d) => addMonths(d, -1))}>
                  ← 前月
                </button>
                <h2>{ym(reqMonth)}のシフト希望</h2>
                <button className="secondary" onClick={() => setReqMonth((d) => addMonths(d, 1))}>
                  次月 →
                </button>
              </div>
              <RequestView month={reqMonth} today={today} data={data} me={meStaff} />
            </>
          )}
        </section>
      )}
    </div>
  )
}
