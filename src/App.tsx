import { useCallback, useEffect, useRef, useState } from 'react'
import { notify, passwordDialog, UiHost } from './lib/ui'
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
import { PeriodNav } from './components/PeriodNav'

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

  return (
    <>
      {auth.state === 'loading' ? (
        <p className="center muted">読み込み中…</p>
      ) : auth.state !== 'in' ? (
        <AuthScreen setup={auth.state === 'setup'} onDone={check} />
      ) : (
        <Main me={auth.me} onLogout={() => setAuth({ state: 'login' })} />
      )}
      <UiHost />
    </>
  )
}

type Tab = 'week' | 'month' | 'requests' | 'admin'

function Main({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const onError = useCallback(
    (msg: string) => {
      notify(msg, 'error')
      if (msg === 'ログインしてください') onLogout()
    },
    [onLogout],
  )
  const data = useAppData(onError)

  const isManager = me.role === 'manager'
  const meStaff = isManager ? undefined : data.staff.find((s) => s.id === me.id)
  const [tab, setTab] = useState<Tab>('week')
  const [today] = useState(() => toDateKey(new Date()))
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  // シフト希望は来月分を出すことが多いので、初期表示は来月
  const [reqMonth, setReqMonth] = useState(() => addMonths(new Date(), 1))
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menu])

  const logout = async () => {
    await api('POST', '/logout').catch(() => {})
    onLogout()
  }

  const changePassword = async () => {
    setMenu(false)
    const r = await passwordDialog()
    if (!r) return
    try {
      await api('POST', '/me/password', r)
      notify('パスワードを変更しました')
    } catch (e) {
      notify((e as Error).message, 'error')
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
  const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`
  const thisWeek = toDateKey(startOfWeek(new Date()))
  const thisMonth = toDateKey(startOfMonth(new Date()))
  const locked = data.locks.some((l) => l.weekStart === toDateKey(weekStart))
  const roleLabel = isManager ? '店長' : 'スタッフ'

  return (
    <div className="app">
      <header className="topbar no-print">
        <div className="topbar-row">
          <h1>シフト管理</h1>
          <div className="user-menu" ref={menuRef}>
            <button className="user-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}>
              <span className="avatar" aria-hidden="true">
                {me.name.slice(0, 1)}
              </span>
              <span className="user-name">{me.name}</span>
              {me.name !== roleLabel && <span className="role-badge">{roleLabel}</span>}
              <span aria-hidden="true">▾</span>
            </button>
            {menu && (
              <div className="menu-pop" role="menu">
                <div className="menu-head">
                  {me.name}
                  {me.name !== roleLabel && `（${roleLabel}）`}
                  <div className="muted small">管理番号 {me.loginId}</div>
                </div>
                <button role="menuitem" onClick={changePassword}>
                  🔑 パスワードを変更
                </button>
                <button role="menuitem" onClick={logout}>
                  ↩ ログアウト
                </button>
              </div>
            )}
          </div>
        </div>
        <nav className="tabs main-tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </nav>
      </header>

      {data.loading ? (
        <p className="muted">読み込み中…</p>
      ) : tab === 'admin' && isManager ? (
        <AdminView data={data} today={today} weekStart={weekStart} setWeekStart={setWeekStart} onOpenSheet={() => setTab('week')} />
      ) : (
        <section className="panel">
          {tab === 'week' && (
            <>
              <PeriodNav
                label={`${md(weekStart)} 〜 ${md(weekEnd)}`}
                prevLabel="前の週"
                nextLabel="次の週"
                onPrev={() => setWeekStart((d) => addDays(d, -7))}
                onNext={() => setWeekStart((d) => addDays(d, 7))}
                onToday={toDateKey(weekStart) !== thisWeek ? () => setWeekStart(startOfWeek(new Date())) : undefined}
                badge={locked ? <span className="badge">🔒 確定</span> : <span className="badge warn">未確定</span>}
                actions={
                  <>
                    <a className="btn secondary small-btn" href={`api/export/week.xlsx?weekStart=${toDateKey(weekStart)}`} download>
                      Excel
                    </a>
                    <button className="secondary small-btn print-btn" onClick={() => window.print()}>
                      印刷
                    </button>
                  </>
                }
              />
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
              <PeriodNav
                label={ym(month)}
                prevLabel="前の月"
                nextLabel="次の月"
                todayLabel="今月"
                onPrev={() => setMonth((d) => addMonths(d, -1))}
                onNext={() => setMonth((d) => addMonths(d, 1))}
                onToday={toDateKey(month) !== thisMonth ? () => setMonth(startOfMonth(new Date())) : undefined}
                actions={
                  isManager && (
                    <a
                      className="btn secondary small-btn"
                      href={`api/export/month.xlsx?month=${toDateKey(month).slice(0, 7)}`}
                      download
                      title="スタッフごと・日ごとの勤務時間と月の合計（給与計算用）"
                    >
                      勤務時間 Excel
                    </a>
                  )
                }
              />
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
              <PeriodNav
                label={`${ym(reqMonth)}の希望`}
                prevLabel="前の月"
                nextLabel="次の月"
                onPrev={() => setReqMonth((d) => addMonths(d, -1))}
                onNext={() => setReqMonth((d) => addMonths(d, 1))}
              />
              <RequestView month={reqMonth} today={today} data={data} me={meStaff} />
            </>
          )}
        </section>
      )}
    </div>
  )
}
