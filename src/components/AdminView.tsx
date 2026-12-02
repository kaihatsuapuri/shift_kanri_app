import { useState } from 'react'
import { PeriodNav } from './PeriodNav'
import { confirmDialog } from '../lib/ui'
import { addDays, addMonths, startOfWeek, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { DutyAssign } from './DutyAssign'
import { RequestView } from './RequestView'
import { StaffPanel } from './StaffPanel'
import { SkillTable } from './SkillTable'
import { ProposalView } from './ProposalView'
import { AnalysisView } from './AnalysisView'
import { StaffingSettings } from './StaffingSettings'
import { HistoryView } from './HistoryView'

type Sub = 'ai' | 'analysis' | 'staffing' | 'learn' | 'week' | 'requests' | 'staff'

type Props = {
  data: AppData
  today: string
  weekStart: Date
  setWeekStart: (d: Date | ((d: Date) => Date)) => void
  onOpenSheet: () => void
}

const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`

/** 店長専用の管理者画面 */
export function AdminView({ data, today, weekStart, setWeekStart, onOpenSheet }: Props) {
  const [sub, setSub] = useState<Sub>('ai')
  const [reqMonth, setReqMonth] = useState(() => addMonths(new Date(), 1))
  const ym = (d: Date) => `${d.getFullYear()}年${d.getMonth() + 1}月`

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayKeys = days.map(toDateKey)
  const weekKey = dayKeys[0]
  const lock = data.locks.find((l) => l.weekStart === weekKey)

  // 今週から先 6 週の確定状況
  const thisWeek = startOfWeek(new Date())
  const upcoming = Array.from({ length: 6 }, (_, i) => addDays(thisWeek, i * 7))

  const toggleLock = async (ws: string, locked: boolean, label: string) => {
    if (locked) {
      if (await confirmDialog(`${label} の週の確定を解除しますか？`, { message: 'スタッフが自分のシフトを変更できるようになります。', ok: '解除' }))
        await data.unlockWeek(ws)
    } else if (await confirmDialog(`${label} の週のシフトを確定しますか？`, { message: '確定後は店長以外だれも変更できなくなります。', ok: '確定する' })) {
      await data.lockWeek(ws)
    }
  }

  return (
    <section className="panel admin">
      <div className="row admin-head">
        <h2>管理者画面</h2>
        <nav className="tabs sub-tabs" role="tablist">
          {(
            [
              ['ai', '✨ AIシフト提案'],
              ['analysis', '📊 分析'],
              ['staffing', '👥 人数・ピーク設定'],
              ['learn', '📚 過去のシフト・学習'],
              ['week', 'シフトの確定・担当'],
              ['requests', '希望一覧'],
              ['staff', 'スタッフ'],
            ] as [Sub, string][]
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={sub === k} className={sub === k ? 'tab active' : 'tab'} onClick={() => setSub(k)}>
              {label}
            </button>
          ))}
        </nav>
      </div>

      {sub === 'ai' && (
        <ProposalView
          data={data}
          weekStart={weekStart}
          setWeekStart={setWeekStart}
          onOpenSheet={onOpenSheet}
          onOpenSettings={() => setSub('staffing')}
        />
      )}

      {sub === 'staffing' && <StaffingSettings data={data} />}

      {sub === 'learn' && <HistoryView data={data} />}

      {sub === 'analysis' && <AnalysisView data={data} weekStart={weekStart} setWeekStart={setWeekStart} />}

      {sub === 'week' && (
        <>
          <PeriodNav
            label={`${md(days[0])} 〜 ${md(days[6])}`}
            prevLabel="前の週"
            nextLabel="次の週"
            onPrev={() => setWeekStart((d) => addDays(d, -7))}
            onNext={() => setWeekStart((d) => addDays(d, 7))}
            onToday={() => setWeekStart(startOfWeek(new Date()))}
            actions={
              <button className="link" onClick={onOpenSheet}>
                シフト表を開く
              </button>
            }
          />

          <div className={`lock-card ${lock ? 'locked' : ''}`}>
            <div>
              <div className="lock-state">{lock ? '🔒 確定済み' : '未確定'}</div>
              <div className="muted small">
                {lock
                  ? `${lock.lockedAt.slice(0, 16)} に${lock.lockedBy ?? '店長'}が確定。店長以外は変更できません。`
                  : 'スタッフは自分の行の時間を変更できます。シフトが決まったら確定してください。'}
              </div>
            </div>
            <button className={lock ? 'secondary' : ''} onClick={() => toggleLock(weekKey, Boolean(lock), md(days[0]))}>
              {lock ? '確定を解除' : 'この週を確定する'}
            </button>
          </div>

          <DutyAssign days={days} dayKeys={dayKeys} today={today} data={data} />

          <h3 className="section-title">これからの週の確定状況</h3>
          <ul className="week-status">
            {upcoming.map((ws) => {
              const key = toDateKey(ws)
              const l = data.locks.find((x) => x.weekStart === key)
              const count = data.shifts.filter((s) => s.date >= key && s.date <= toDateKey(addDays(ws, 6))).length
              return (
                <li key={key} className={key === weekKey ? 'current' : ''}>
                  <button className="link" onClick={() => setWeekStart(ws)}>
                    {md(ws)} 〜 {md(addDays(ws, 6))}
                  </button>
                  <span className="muted small">シフト {count}件</span>
                  <span className={l ? 'badge' : 'badge warn'}>{l ? '確定済み' : '未確定'}</span>
                  <button className="link" onClick={() => toggleLock(key, Boolean(l), md(ws))}>
                    {l ? '解除' : '確定'}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {sub === 'requests' && (
        <>
          <PeriodNav
            label={`${ym(reqMonth)}のシフト希望`}
            prevLabel="前の月"
            nextLabel="次の月"
            onPrev={() => setReqMonth((d) => addMonths(d, -1))}
            onNext={() => setReqMonth((d) => addMonths(d, 1))}
          />
          <RequestView month={reqMonth} today={today} data={data} />
        </>
      )}

      {sub === 'staff' && (
        <>
          <StaffPanel data={data} />
          <SkillTable data={data} />
        </>
      )}
    </section>
  )
}
