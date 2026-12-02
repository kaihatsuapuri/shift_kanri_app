import { useState } from 'react'
import { confirmDialog, notify, promptDialog } from '../lib/ui'
import type { Shift, Staff } from '../types'
import { WEEKDAYS, addDays, fmtHours, formatRange, formatRequestTimes, toDateKey } from '../lib/date'
import type { AppData } from '../lib/store'
import { DUTIES } from '../../shared/duties.js'
import { POSITIONS } from '../../shared/positions.js'
import { holidayName } from '../../shared/holidays.js'
import { netHours } from '../../shared/hours.js'
import { dayCoverage } from '../../shared/scheduler.js'
import { ShiftDialog } from './ShiftDialog'
import { CellMenu, type Clip } from './CellMenu'
import { buildPresets } from '../lib/presets'
import { useCellGestures, useSwipe } from '../lib/gestures'

type Props = {
  weekStart: Date
  today: string
  data: AppData
  /** スタッフとして見ているときはそのスタッフ（閲覧のみ） */
  me?: Staff
  /** 横スワイプで週を移動 */
  onPrevWeek?: () => void
  onNextWeek?: () => void
}

const dutyById = new Map(DUTIES.map((d) => [d.id, d]))

/** 担当の色丸を重ねて表示（紙のシフト表で時間を色ペンで囲むのと同じ） */
const posById = new Map(POSITIONS.map((p) => [p.id, p]))

/** 配置チェック：同じ時間帯の不足をまとめて1行にする */
function groupByBand(items: { band: string; text: string }[]) {
  const m = new Map<string, string[]>()
  for (const it of items) m.set(it.band, [...(m.get(it.band) ?? []), it.text])
  return [...m.entries()]
}
/** 「ランチピーク」→「ランチ★」（短く） */
const bandShort = (b: string) => b.replace(/ピーク$/, '★')

function ShiftText({ shift, showPos }: { shift: Shift; showPos?: boolean }) {
  const pos = showPos && shift.position ? posById.get(shift.position) : undefined
  const colors = shift.duties.map((id) => dutyById.get(id)?.color).filter(Boolean) as string[]
  // 色の輪を内側から順に重ね、輪の間に紙色の隙間を入れる
  const shadow = colors
    .flatMap((c, i) => [`0 0 0 ${1.5 + i * 2.5}px ${c}`, `0 0 0 ${2.5 + i * 2.5}px var(--paper)`])
    .slice(0, -1)
    .join(', ')
  return (
    <span
      className={`shift-text ${colors.length ? 'circled' : ''}`}
      style={colors.length ? { boxShadow: shadow, margin: `${1 + colors.length * 2.5}px` } : undefined}
      title={shift.duties.map((id) => dutyById.get(id)?.label).join('・') || undefined}
    >
      {formatRange(shift.start, shift.end)
        .split('-')
        .map((t, i) => (i === 0 ? t : [<wbr key={i} />, '-' + t]))}
      {pos && (
        <span className="pos-mini no-print" style={{ color: pos.color }} title={pos.label}>
          {pos.short}
        </span>
      )}
    </span>
  )
}

// 合計は実働時間（休憩を引いた時間）。紙のシフト表と同じ
let BREAKS: { hours: number; minutes: number }[] | undefined
const dayHours = (list: Shift[]) => list.reduce((sum, s) => sum + netHours(s, BREAKS), 0)

export function WeekTable({ weekStart, today, data, me, onPrevWeek, onNextWeek }: Props) {
  const [editing, setEditing] = useState<{ staffId: string; date: string } | null>(null)
  BREAKS = data.breaks
  // 担当モード：担当を選んでマスを押すと丸がつく（店長のみ）
  const [dutyMode, setDutyMode] = useState(false)
  const [activeDuty, setActiveDuty] = useState(DUTIES[0].id)
  const [busy, setBusy] = useState(false)
  // 長押しメニュー・コピーした時間・スワイプの向き
  const [menu, setMenu] = useState<{ staffId: string; date: string } | null>(null)
  const [clip, setClip] = useState<Clip | null>(null)
  const [slide, setSlide] = useState<'left' | 'right' | null>(null)
  const gestures = useCellGestures()
  const swipe = useSwipe(
    () => {
      if (!onNextWeek || editing || menu) return
      setSlide('left')
      onNextWeek()
    },
    () => {
      if (!onPrevWeek || editing || menu) return
      setSlide('right')
      onPrevWeek()
    },
  )
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayKeys = days.map(toDateKey)
  const weekKey = dayKeys[0]
  // canEdit = 店長（全員分・備考・担当を編集できる）
  const canEdit = !me
  const lock = data.locks.find((l) => l.weekStart === weekKey)
  // スタッフは自分の行だけ、確定前の週だけ時間を変更できる
  const canEditRow = (staffId: string) => canEdit || (me?.id === staffId && !lock)

  const shiftsOf = (staffId: string, date: string) =>
    data.shifts.filter((s) => s.staffId === staffId && s.date === date).sort((a, b) => a.start.localeCompare(b.start))
  const findReq = (staffId: string, date: string) =>
    data.requests.find((r) => r.staffId === staffId && r.date === date)
  const isSlashed = (staffId: string, date: string) => data.marks.some((m) => m.staffId === staffId && m.date === date)
  const nameOf = (staffId: string) => data.staff.find((x) => x.id === staffId)?.name ?? ''
  const mdOf = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`
  /** 斜線＝その日は休み。シフトが入っている日に斜線をつけるときは、シフトを消してよいか確認する */
  const toggleSlash = async (staffId: string, date: string) => {
    const on = !isSlashed(staffId, date)
    const r = await data.setMark(staffId, date, on)
    if (r !== 'confirm') return
    const times = shiftsOf(staffId, date)
      .map((x) => formatRange(x.start, x.end))
      .join(' / ')
    const yes = await confirmDialog(`${mdOf(date)} を休み（斜線）にしますか？`, {
      message: `${nameOf(staffId)} さんのこの日のシフト（${times}）は削除されます。`,
      ok: 'シフトを消して休みにする',
      danger: true,
    })
    if (yes) await data.setMark(staffId, date, true, true)
  }
  /** マスをタップ：斜線の日は、先に斜線を外すか確認してから時間の入力へ */
  const openEditor = async (staffId: string, date: string) => {
    if (isSlashed(staffId, date)) {
      const yes = await confirmDialog(`${mdOf(date)} は休み（斜線）の日です`, {
        message: '斜線を外して、勤務時間を入力しますか？',
        ok: '斜線を外して入力',
      })
      if (!yes) return
      if (!(await data.setMark(staffId, date, false))) return
    }
    setEditing({ staffId, date })
  }
  const noteOf = (staffId: string) =>
    data.notes.find((n) => n.staffId === staffId && n.weekStart === weekKey)?.note ?? ''

  const parts = data.staff.filter((s) => s.kind !== 'employee')
  const employees = data.staff.filter((s) => s.kind === 'employee')
  const idsOf = (list: Staff[]) => new Set(list.map((s) => s.id))
  const partIds = idsOf(parts)

  const weekShifts = data.shifts.filter((s) => s.date >= dayKeys[0] && s.date <= dayKeys[6])
  const staffById = new Map(data.staff.map((x) => [x.id, x]))
  const partTotals = dayKeys.map((k) => dayHours(weekShifts.filter((s) => s.date === k && partIds.has(s.staffId))))
  const allTotals = dayKeys.map((k) => dayHours(weekShifts.filter((s) => s.date === k)))
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

  const editNote = async (s: Staff) => {
    if (!canEdit) return
    const next = await promptDialog(`${s.name} さんの備考`, {
      value: noteOf(s.id),
      placeholder: '例：研修中、テスト期間',
      message: 'この週の備考欄に表示されます（空欄にすると消えます）',
      ok: '保存',
      multiline: true,
    })
    if (next !== null) data.setNote(s.id, weekKey, next)
  }

  /** 担当モードでシフトを押したとき：丸をつける／外す（同じ日の同じ担当は1人だけ） */
  const toggleDuty = async (sh: Shift) => {
    if (busy) return
    setBusy(true)
    const has = sh.duties.includes(activeDuty)
    await data.assignDuties([{ date: sh.date, dutyId: activeDuty, shiftId: has ? null : sh.id }])
    setBusy(false)
  }
  const unassignedOn = (date: string) => {
    const list = weekShifts.filter((x) => x.date === date)
    if (!list.length) return []
    return DUTIES.filter((d) => !list.some((x) => x.duties.includes(d.id)))
  }
  const active = dutyById.get(activeDuty)!

  const renderRow = (s: Staff) => {
    const weekTotal = dayHours(weekShifts.filter((x) => x.staffId === s.id))
    const note = noteOf(s.id)
    return (
      <tr key={s.id} className={me?.id === s.id ? 'mine' : ''}>
        <th scope="row" className="name">
          {s.name}
          {canEdit && s.skills && Object.keys(s.skills).length > 0 && (
            <div className="skill-mini no-print" title="ポジションのスキル（10段階）">
              {POSITIONS.filter((p) => s.skills![p.id]).map((p) => (
                <span key={p.id} style={{ color: p.color }}>
                  {p.short}
                  {s.skills![p.id]}
                </span>
              ))}
            </div>
          )}
        </th>
        {dayKeys.map((key) => {
          const list = shiftsOf(s.id, key)
          const req = canEdit && list.length === 0 ? findReq(s.id, key) : undefined
          return (
            <td key={key} className={`slot ${key === today ? 'today' : ''} ${isSlashed(s.id, key) ? 'slashed' : ''}`}>
              {dutyMode ? (
                <div className="slot-btn duty-slot">
                  {list.map((sh) => (
                    <button
                      key={sh.id}
                      className={`slot-line duty-pick ${sh.duties.includes(activeDuty) ? 'picked' : ''}`}
                      onClick={() => toggleDuty(sh)}
                      aria-label={`${s.name} ${key} ${formatRange(sh.start, sh.end)} に${active.label}`}
                      aria-pressed={sh.duties.includes(activeDuty)}
                    >
                      <ShiftText shift={sh} showPos={canEdit} />
                    </button>
                  ))}
                </div>
              ) : (
              <button
                className="slot-btn"
                disabled={!canEditRow(s.id)}
                {...gestures(`${s.id}|${key}`, {
                  tap: () => openEditor(s.id, key),
                  double: () => toggleSlash(s.id, key),
                  long: () => setMenu({ staffId: s.id, date: key }),
                })}
                aria-label={`${s.name} ${key} のシフト`}
                aria-haspopup="menu"
              >
                {list.map((sh) => (
                  <span key={sh.id} className="slot-line">
                    <ShiftText shift={sh} showPos={canEdit} />
                  </span>
                ))}
                {req && (
                  <span className={`req-hint no-print ${req.kind === 'available' ? 'ok' : 'ng'}`}>
                    {req.kind === 'available'
                      ? formatRequestTimes(req)
                          .split(' / ')
                          .map((t, i) => <span key={i} className="req-hint-line">{i === 0 ? `希望 ${t}` : t}</span>)
                      : '× 不可'}
                  </span>
                )}
              </button>
              )}
            </td>
          )
        })}
        <td className={`remarks rm ${canEdit ? 'editable' : ''}`} onClick={() => editNote(s)}>
          {s.kind === 'employee' && <div className="remarks-total">{fmtHours(weekTotal)}</div>}
          {note && <div className="remarks-note">{note}</div>}
        </td>
      </tr>
    )
  }

  if (data.staff.length === 0) {
    return <p className="muted">{canEdit ? '管理者画面の「スタッフ」から追加すると、シフト表が表示されます。' : 'スタッフがいません。'}</p>
  }

  const editingStaff = editing && data.staff.find((s) => s.id === editing.staffId)

  return (
    <>
      <div className={`lock-banner no-print ${lock ? 'locked' : ''}`}>
        {lock ? (
          <>
            🔒 この週のシフトは<strong>確定済み</strong>です
            {canEdit ? '（店長は引き続き変更できます。確定の解除は管理者画面から）' : '。変更したいときは店長に相談してください。'}
          </>
        ) : canEdit ? (
          <>この週は<strong>未確定</strong>です。スタッフは自分の行の時間を変更できます。</>
        ) : (
          <>この週は<strong>未確定</strong>です。<strong>自分の行</strong>のマスを押すと時間を変更できます。</>
        )}
      </div>
      {canEdit && (
        <div className={`duty-bar no-print ${dutyMode ? 'on' : ''}`} style={{ '--duty': active.color } as React.CSSProperties}>
          {!dutyMode ? (
            <button className="secondary duty-mode-btn" onClick={() => setDutyMode(true)}>
              <span className="legend-ring" style={{ borderColor: DUTIES[0].color }} /> 担当を振り分ける
            </button>
          ) : (
            <>
              <span className="duty-bar-label">担当を選んで、人のマスを押すと丸がつきます（もう一度押すと外れます）</span>
              <div className="duty-palette" role="radiogroup" aria-label="振り分ける担当">
                {DUTIES.map((d) => {
                  const left = dayKeys.filter((k) => unassignedOn(k).some((u) => u.id === d.id)).length
                  return (
                    <button
                      key={d.id}
                      role="radio"
                      aria-checked={activeDuty === d.id}
                      className={`duty-toggle ${activeDuty === d.id ? 'on' : ''}`}
                      style={{ '--duty': d.color } as React.CSSProperties}
                      data-duty={d.id}
                      onClick={() => setActiveDuty(d.id)}
                    >
                      <span className="duty-ring" />
                      {d.label}
                      {left > 0 && <span className="left-count">残り{left}日</span>}
                    </button>
                  )
                })}
              </div>
              <button onClick={() => setDutyMode(false)}>終了</button>
            </>
          )}
        </div>
      )}
      <div
        key={weekKey}
        className={`sheet ${dutyMode ? 'duty-mode' : ''} ${slide ? `slide-${slide}` : ''}`}
        style={dutyMode ? ({ '--duty': active.color } as React.CSSProperties) : undefined}
        {...swipe}
      >
        <div className="sheet-title">シ フ ト 表</div>
        <div className="sheet-meta">
          <span>{weekStart.getFullYear()}年</span>
          <span className="sheet-legend">
            {DUTIES.map((d) => (
              <span key={d.id}>
                <span className="legend-ring" style={{ borderColor: d.color }} />={d.label}
              </span>
            ))}
          </span>
        </div>
        <div className="table-wrap">
          <table className="sheet-table">
            <colgroup>
              <col className="col-name" />
              {dayKeys.map((k) => (
                <col key={k} />
              ))}
              <col className="col-remarks" />
            </colgroup>
            <thead>
              <tr>
                <th />
                {days.map((d, i) => (
                  <th key={dayKeys[i]} className={`${dayKeys[i] === today ? 'today' : ''} wd-${d.getDay()} ${holidayName(dayKeys[i]) ? 'holiday' : ''}`}>
                    {d.getMonth() + 1}/{d.getDate()}
                    <br />({WEEKDAYS[d.getDay()]})
                    {holidayName(dayKeys[i]) && <div className="hol">{holidayName(dayKeys[i])}</div>}
                    {dutyMode && (
                      <div className="unassigned no-print" title="まだ決まっていない担当">
                        {unassignedOn(dayKeys[i]).map((u) => (
                          <span key={u.id} className="legend-ring" style={{ borderColor: u.color }} />
                        ))}
                      </div>
                    )}
                  </th>
                ))}
                <th className="rm">備 考</th>
              </tr>
            </thead>
            <tbody>
              {parts.map(renderRow)}
              {employees.length > 0 && (
                <tr className="section-gap" aria-hidden="true">
                  <td colSpan={9} />
                </tr>
              )}
              {employees.map(renderRow)}
            </tbody>
            <tfoot>
              {canEdit && data.settings && (
                <tr className="coverage no-print">
                  <th scope="row">配置チェック</th>
                  {dayKeys.map((k) => {
                    const c = dayCoverage(k, weekShifts.filter((x) => x.date === k), staffById, data.settings)
                    return (
                      <td
                        key={k}
                        className={c.shortages.length ? 'short' : c.overs.length || c.warnings.length ? 'over' : 'ok'}
                        title={['時間帯ごとに、スキルが基準以上の人が必要人数いるか', ...c.warnings].join('\n')}
                      >
                        {groupByBand(c.shortages.map((x) => ({ band: x.band, text: `${posById.get(x.position)?.short}-${x.lack}` }))).map(
                          ([band, items]) => (
                            <div key={'s' + band} className="cov-line">
                              <span className="cov-band">{bandShort(band)}</span>
                              {items.join(' ')}
                            </div>
                          ),
                        )}
                        {groupByBand(c.overs.map((x) => ({ band: x.band, text: `${posById.get(x.position)?.short}+${x.extra}` }))).map(
                          ([band, items]) => (
                            <div key={'o' + band} className="cov-line over-text">
                              <span className="cov-band">{bandShort(band)}</span>
                              {items.join(' ')}
                            </div>
                          ),
                        )}
                        {c.warnings.length > 0 && <div className="over-text">⚠ベテラン不在</div>}
                        {!c.shortages.length && !c.overs.length && !c.warnings.length && '✓'}
                      </td>
                    )
                  })}
                  <td className="rm" />
                </tr>
              )}
              <tr className="sum">
                <th scope="row">合 計</th>
                {partTotals.map((h, i) => (
                  <td key={dayKeys[i]}>{fmtHours(h)}</td>
                ))}
                <td className="rm">{fmtHours(sum(partTotals))}</td>
              </tr>
              <tr className="grand">
                <th scope="row">(総合計)</th>
                {allTotals.map((h, i) => (
                  <td key={dayKeys[i]}>({fmtHours(h)})</td>
                ))}
                <td className="rm">({fmtHours(sum(allTotals))})</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="gesture-help no-print" aria-label="操作方法">
        <span>
          <b>タップ</b>勤務時間の入力・編集
        </span>
        <span>
          <b>ダブルタップ</b>斜線の追加・解除
        </span>
        <span>
          <b>長押し</b>詳細メニュー
        </span>
        <span>
          <b>横スワイプ</b>日付（週）の移動
        </span>
        <span>
          <b>縦スクロール</b>スタッフ一覧の移動
        </span>
      </div>
      {canEdit && (
        <p className="muted small no-print">
          時間は「6.5-14」の形で入力。備考欄もタップで編集できます。担当の振り分けと週の確定は「管理者画面」から行います。
        </p>
      )}

      {menu &&
        (() => {
          const st = data.staff.find((x) => x.id === menu.staffId)
          if (!st) return null
          const list = shiftsOf(menu.staffId, menu.date)
          const close = () => setMenu(null)
          return (
            <CellMenu
              staff={st}
              date={menu.date}
              shifts={list}
              request={findReq(menu.staffId, menu.date)}
              slashed={isSlashed(menu.staffId, menu.date)}
              clip={clip}
              onClose={close}
              onEdit={() => {
                close()
                openEditor(menu.staffId, menu.date)
              }}
              onToggleSlash={() => {
                close()
                toggleSlash(menu.staffId, menu.date)
              }}
              onCopy={() => {
                setClip({ name: st.name, ranges: list.map((x) => ({ start: x.start, end: x.end, position: x.position })) })
                close()
              }}
              onPaste={() => {
                if (!clip) return
                close()
                if (isSlashed(menu.staffId, menu.date)) return notify('休み（斜線）の日には貼り付けできません。先に斜線を外してください', 'error')
                data.saveDayShifts(
                  menu.staffId,
                  menu.date,
                  clip.ranges.map((r) => ({
                    id: crypto.randomUUID(),
                    staffId: menu.staffId,
                    date: menu.date,
                    start: r.start,
                    end: r.end,
                    duties: [],
                    position: canEdit ? r.position : undefined,
                  })),
                  list,
                )
              }}
              onDelete={async () => {
                close()
                if (!(await confirmDialog(`${st.name} さんの ${menu.date.slice(5).replace('-', '/')} のシフトを削除しますか？`, { ok: '削除', danger: true })))
                  return
                data.saveDayShifts(menu.staffId, menu.date, [], list)
              }}
            />
          )
        })()}

      {editing && editingStaff && (
        <ShiftDialog
          staff={editingStaff}
          date={editing.date}
          shifts={shiftsOf(editing.staffId, editing.date)}
          request={findReq(editing.staffId, editing.date)}
          canEditDuties={canEdit}
          presets={buildPresets(data.shifts, editing.staffId, editing.date, data.settings?.patternWeeks ?? 12)}
          open={data.settings?.open}
          close={data.settings?.close}
          onClose={() => setEditing(null)}
          onDayOff={async () => {
            const ok = await data.setMark(editing.staffId, editing.date, true, true)
            if (ok) setEditing(null)
          }}
          onSave={async (next) => {
            const ok = await data.saveDayShifts(
              editing.staffId,
              editing.date,
              next,
              shiftsOf(editing.staffId, editing.date),
            )
            if (ok) setEditing(null)
          }}
        />
      )}
    </>
  )
}
