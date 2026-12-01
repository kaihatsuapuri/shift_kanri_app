export type Counts = Record<string, number>
export type Band = { id: string; label: string; start: string; end: string; weekday: Counts; busy: Counts }
export type Settings = {
  open: string
  close: string
  bands: Band[]
  minSkill: number
  includeNoRequest: boolean
  maxWeeklyHours: number
  minShiftHours: number
  maxShiftHours: number
}
export type DayCoverage = {
  busy: boolean
  bands: { id: string; label: string; need: Counts; have: Counts }[]
  shortages: { band: string; position: string; lack: number }[]
  roles: Map<string, string>
}
export type ProposedShift = { staffId: string; date: string; start: string; end: string; position: string }

export declare const DEFAULT_SETTINGS: Settings
export declare function normalizeSettings(s: Partial<Settings> | undefined | null): Settings
export declare function toMin(t: string): number
export declare function fromMin(m: number): string
export declare function dayCoverage(
  date: string,
  dayShifts: { id: string; staffId: string; start: string; end: string; position?: string }[],
  staffById: Map<string, { skills?: Record<string, number> }>,
  settings: Partial<Settings> | undefined | null,
): DayCoverage
