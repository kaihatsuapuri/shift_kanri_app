export type Staff = {
  id: string
  loginId: string
  name: string
  color: string
  /** part: アルバイト / employee: 社員（シフト表の下段） */
  kind: 'part' | 'employee'
  /** ポジションごとのスキル 1〜10（店長にだけ届く） */
  skills?: Record<string, number>
}

export type Shift = {
  id: string
  staffId: string
  date: string // YYYY-MM-DD
  start: string // HH:mm
  end: string // HH:mm
  /** 担当（色丸）の id */
  duties: string[]
  /** このシフトで入るポジション（kitchen / drink / hall / back）。未指定なら空 */
  position?: string
  /** AIが提案したときの配置理由（店長にだけ届く） */
  reasons?: string[]
}

/** シフト表の備考欄（スタッフ×週） */
export type WeekNote = {
  staffId: string
  weekStart: string // その週の月曜 YYYY-MM-DD
  note: string
}

/** 店長が確定した週（確定後は店長以外は変更できない） */
export type WeekLock = {
  weekStart: string // その週の月曜 YYYY-MM-DD
  lockedAt: string
  lockedBy?: string
}

/** スタッフが提出するシフト希望 */
export type ShiftRequest = {
  id: string
  staffId: string
  date: string // YYYY-MM-DD
  kind: 'available' | 'unavailable'
  start?: string // kind === 'available' のときの希望時間
  end?: string
  /** 午前＋午後など、2回に分けて入りたいときの2回目 */
  start2?: string
  end2?: string
  note?: string
}

/** ログイン中のユーザー */
export type Me = {
  id: string
  loginId: string
  name: string
  role: 'manager' | 'staff'
  color: string
}

/** シフト表のマスの斜線（休み） */
export type CellMark = {
  staffId: string
  date: string
}
