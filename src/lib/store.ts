import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CellMark, Shift, ShiftRequest, Staff, WeekLock, WeekNote } from '../types'
import { api } from './api'
import type { ProposedShift, Settings, DayCoverage } from '../../shared/scheduler.js'

type Data = {
  staff: Staff[]
  shifts: Shift[]
  requests: ShiftRequest[]
  notes: WeekNote[]
  locks: WeekLock[]
  marks: CellMark[]
  /** AIシフト提案の設定（店長にだけ届く） */
  settings?: Settings
  /** 休憩のルール（実働時間の計算用） */
  breaks?: { hours: number; minutes: number }[]
  /** 本人が登録して承認を待っている人（店長にだけ届く） */
  pending?: { id: string; loginId: string; name: string; createdAt: string }[]
  /** 次に自動で割り振る管理番号（店長にだけ届く） */
  nextLoginId?: string
}
const EMPTY: Data = { staff: [], shifts: [], requests: [], notes: [], locks: [], marks: [] }

export type Proposal = {
  shifts: ProposedShift[]
  coverage: Record<string, Omit<DayCoverage, 'roles'>>
  notes: string[]
}

/**
 * サーバーのデータと操作をまとめたフック。
 * 操作のたびにサーバーへ保存し、最新のデータを取り直す。
 * 他の人の変更は 30 秒ごと・タブに戻ったときに反映する。
 */
export function useAppData(onError: (msg: string) => void) {
  const [data, setData] = useState<Data>(EMPTY)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      setData(await api<Data>('GET', '/data'))
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [onError])

  useEffect(() => {
    reload()
    const timer = setInterval(reload, 30_000)
    const onFocus = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [reload])

  const actions = useMemo(() => {
    const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
      try {
        await fn()
        await reload()
        return true
      } catch (e) {
        onError((e as Error).message)
        return false
      }
    }
    return {
      reload,
      /** スタッフを追加。管理番号が空欄なら自動で割り振られる。割り振られた番号を返す（失敗なら null） */
      addStaff: async (s: { name: string; loginId: string; password: string; kind: Staff['kind'] }) => {
        let assigned: string | null = null
        const ok = await run(async () => {
          assigned = (await api<{ loginId: string }>('POST', '/staff', s)).loginId
        })
        return ok ? assigned : null
      },
      /** 過去のシフト（CSV）を取り込む前の確認 */
      previewHistory: async (text: string) => {
        try {
          return await api<{
            weeks: { weekStart: string; shifts: number; existing: number }[]
            unknown: { name: string; kind: Staff['kind'] }[]
            errors: string[]
          }>('POST', '/history/preview', { text })
        } catch (e) {
          onError((e as Error).message)
          return null
        }
      },
      importHistory: async (o: { text: string; mode: 'skip' | 'replace'; createMissing: boolean; password?: string }) => {
        try {
          const r = await api<{ inserted: number; created: { name: string; loginId: string }[]; skippedWeeks: number; notImported: string[] }>(
            'POST',
            '/history/import',
            o,
          )
          await reload()
          return r
        } catch (e) {
          onError((e as Error).message)
          return null
        }
      },
      approveStaff: (id: string, kind: Staff['kind']) => run(() => api('POST', `/staff/${id}/approve`, { kind })),
      updateStaff: (id: string, patch: Partial<Pick<Staff, 'name' | 'kind'>>) =>
        run(() => api('PATCH', `/staff/${id}`, patch)),
      setSkill: (id: string, position: string, level: number | null) =>
        run(() => api('PUT', `/staff/${id}/skills`, { position, level })),
      moveStaff: (id: string, dir: 'up' | 'down') => run(() => api('POST', `/staff/${id}/move`, { dir })),
      removeStaff: (id: string) => run(() => api('DELETE', `/staff/${id}`)),
      resetStaffPassword: (id: string, password: string) =>
        run(() => api('POST', `/staff/${id}/password`, { password })),
      /** あるスタッフ・ある日のシフトをまとめて置き換える（1日2回勤務に対応） */
      saveDayShifts: (staffId: string, date: string, next: Shift[], prev: Shift[]) =>
        run(async () => {
          for (const old of prev) if (!next.some((n) => n.id === old.id)) await api('DELETE', `/shifts/${old.id}`)
          for (const s of next) await api('PUT', `/shifts/${s.id}`, { ...s, staffId, date })
        }),
      /** 担当の振り分け：複数の (日付, 担当, シフト) をまとめて反映 */
      assignDuties: (items: { date: string; dutyId: string; shiftId: string | null }[]) =>
        run(async () => {
          for (const it of items) await api('PUT', `/duties/${it.date}/${it.dutyId}`, { shiftId: it.shiftId })
        }),
      /**
       * 斜線（休み）をつける／外す。
       * シフトが入っている日に斜線をつけるときは、removeShifts を付けないと 'confirm' が返る（シフトは消えない）
       */
      setMark: async (staffId: string, date: string, on: boolean, removeShifts = false): Promise<boolean | 'confirm'> => {
        let needs = false
        const ok = await run(async () => {
          const r = await api<{ needsConfirm?: boolean }>('PUT', '/marks', { staffId, date, on, removeShifts })
          needs = Boolean(r?.needsConfirm)
        })
        return ok && needs ? 'confirm' : ok
      },
      saveSettings: (settings: Settings) => run(() => api('PUT', '/settings', settings)),
      /** 提案を作る（保存はしない） */
      propose: async (weekStart: string, mode: 'fill' | 'replace', seed: number): Promise<Proposal | null> => {
        try {
          return await api<Proposal>('POST', '/proposal', { weekStart, mode, seed })
        } catch (e) {
          onError((e as Error).message)
          return null
        }
      },
      applyProposal: (weekStart: string, mode: 'fill' | 'replace', shifts: ProposedShift[]) =>
        run(() => api('POST', '/proposal/apply', { weekStart, mode, shifts })),
      lockWeek: (weekStart: string) => run(() => api('PUT', `/locks/${weekStart}`)),
      unlockWeek: (weekStart: string) => run(() => api('DELETE', `/locks/${weekStart}`)),
      setNote: (staffId: string, weekStart: string, note: string) =>
        run(() => api('PUT', `/notes/${staffId}/${weekStart}`, { note })),
      upsertRequest: (req: ShiftRequest) => run(() => api('PUT', `/requests/${req.id}`, req)),
      deleteRequest: (id: string) => run(() => api('DELETE', `/requests/${id}`)),
    }
  }, [reload, onError])

  return { ...data, loading, ...actions }
}

export type AppData = ReturnType<typeof useAppData>
