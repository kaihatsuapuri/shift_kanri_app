export type Counts = Record<string, number>
export type Band = { id: string; label: string; start: string; end: string; peak: boolean; weekday: Counts; busy: Counts }
export type Peak = { id: string; label: string; start: string; end: string; days: 'all' | 'weekday' | 'busy'; extra: Counts }
export type Settings = {
  open: string
  close: string
  bands: Band[]
  peaks: Peak[]
  minSkill: number
  veteranSkill: number
  traineeMinSkill: number
  includeNoRequest: boolean
  maxWeeklyHours: number
  minShiftHours: number
  maxShiftHours: number
  usePatterns: boolean
  patternWeeks: number
  unskilledAsCapable: boolean
  breaks: { hours: number; minutes: number }[]
}
export type BandCoverage = {
  id: string
  label: string
  start: string
  end: string
  peak: boolean
  isPeak: boolean
  active: boolean
  need: Counts
  have: Counts
  max: Counts
  veteran: number
}
export type DayCoverage = {
  busy: boolean
  bands: BandCoverage[]
  shortages: { band: string; position: string; lack: number }[]
  overs: { band: string; position: string; extra: number }[]
  warnings: string[]
  roles: Map<string, string>
}
export type ProposedShift = {
  staffId: string
  date: string
  start: string
  end: string
  position: string
  reasons: string[]
}
export type FairnessRow = {
  staffId: string
  name: string
  kind: string
  hours: number
  days: number
  busyDays: number
  peakHours: number
  duties: number
  wanted: number
  granted: number
  againstRequest: number
  flags: string[]
}

type StaffLike = { id: string; name: string; kind?: string; skills?: Record<string, number> }
type ShiftLike = { id: string; staffId: string; date: string; start: string; end: string; position?: string; duties?: string[] }
type RequestLike = { staffId: string; date: string; kind: string }

export declare const DEFAULT_SETTINGS: Settings
export declare function normalizeSettings(s: Partial<Settings> | undefined | null): Settings
export declare function toMin(t: string): number
export declare function fromMin(m: number): string
export declare function dayCoverage(
  date: string,
  dayShifts: ShiftLike[],
  staffById: Map<string, { skills?: Record<string, number> }>,
  settings: Partial<Settings> | undefined | null,
): DayCoverage
export declare function analyzeFairness(o: {
  dayKeys: string[]
  staff: StaffLike[]
  shifts: ShiftLike[]
  requests: RequestLike[]
  settings: Partial<Settings> | undefined | null
}): { rows: FairnessRow[]; avg: { hours: number; busyDays: number; peakHours: number; duties: number } }
export declare function needTimeline(
  settings: Partial<Settings> | undefined | null,
  busy: boolean,
): { times: string[]; need: Record<string, number[]>; peak: boolean[]; peaks: { label: string; a: number; b: number }[] }
export declare function learnStaffing(o: {
  history: { staffId: string; date: string; start: string; end: string }[]
  settings: Partial<Settings> | undefined | null
}): { settings: Settings; actual: Record<'weekday' | 'busy', { times: string[]; avg: number[] }>; days: { weekday: number; busy: number } } | null
