import { useState } from 'react'
import './App.css'
import type { Shift, Staff } from './types'
import { useLocalStorage } from './lib/useLocalStorage'
import { addDays, startOfWeek } from './lib/date'
import { StaffPanel } from './components/StaffPanel'
import { WeekTable } from './components/WeekTable'

function App() {
  const [staff, setStaff] = useLocalStorage<Staff[]>('shift-app:staff', [])
  const [shifts, setShifts] = useLocalStorage<Shift[]>('shift-app:shifts', [])
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))

  const weekEnd = addDays(weekStart, 6)
  const label = `${weekStart.getFullYear()}年 ${weekStart.getMonth() + 1}/${weekStart.getDate()} 〜 ${weekEnd.getMonth() + 1}/${weekEnd.getDate()}`

  return (
    <div className="app">
      <header>
        <h1>シフト管理</h1>
      </header>
      <main>
        <StaffPanel
          staff={staff}
          onAdd={(s) => setStaff((prev) => [...prev, s])}
          onRemove={(id) => {
            setStaff((prev) => prev.filter((s) => s.id !== id))
            setShifts((prev) => prev.filter((s) => s.staffId !== id))
          }}
        />
        <section className="panel grow">
          <div className="row week-nav">
            <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, -7))}>
              ← 前週
            </button>
            <h2>{label}</h2>
            <button className="secondary" onClick={() => setWeekStart((d) => addDays(d, 7))}>
              次週 →
            </button>
            <button className="link" onClick={() => setWeekStart(startOfWeek(new Date()))}>
              今週
            </button>
          </div>
          <WeekTable
            weekStart={weekStart}
            staff={staff}
            shifts={shifts}
            onUpsert={(shift) =>
              setShifts((prev) => [...prev.filter((s) => s.id !== shift.id), shift])
            }
            onDelete={(id) => setShifts((prev) => prev.filter((s) => s.id !== id))}
          />
        </section>
      </main>
    </div>
  )
}

export default App
