export type HistoryWeek = {
  weekStart: string
  rows: { name: string; kind?: 'part' | 'employee'; shifts: { date: string; start: string; end: string }[] }[]
}
export type DowPattern = { count: number; freq: number; start?: string; end?: string; label?: string }
export type StaffPattern = { weeks: number; avgWeekHours: number; avgDays: number; dow: DowPattern[] }

export declare function parseRangeText(raw: string): { start: string; end: string } | null
export declare function parseHistoryCsv(text: string): { weeks: HistoryWeek[]; errors: string[] }
export declare function learnPatterns(o: {
  shifts: { staffId: string; date: string; start: string; end: string }[]
  before: string
  weeks?: number
}): Map<string, StaffPattern>
export declare const WEEKDAY_LABELS: string[]
