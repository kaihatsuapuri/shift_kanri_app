export type BreakRule = { hours: number; minutes: number }
export declare const DEFAULT_BREAKS: BreakRule[]
export declare function spanMinutes(s: { start: string; end: string }): number
export declare function breakMinutes(span: number, rules?: BreakRule[]): number
export declare function netHours(s: { start: string; end: string }, rules?: BreakRule[]): number
