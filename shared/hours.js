// 勤務時間の計算（休憩の差し引き）。サーバーと画面の両方から使う
// 過去のシフト表から：6時間以上の勤務は休憩30分を引いている（70日分すべて一致）

/** 初期の休憩ルール：hours 時間以上なら minutes 分を引く（いちばん長い条件を1つだけ使う） */
export const DEFAULT_BREAKS = [{ hours: 6, minutes: 30 }]

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** 拘束時間（分） */
export function spanMinutes(s) {
  let m = toMin(s.end) - toMin(s.start)
  if (m <= 0) m += 1440
  return m
}

/** 休憩（分） */
export function breakMinutes(span, rules = DEFAULT_BREAKS) {
  let b = 0
  for (const r of rules ?? []) if (span >= r.hours * 60) b = Math.max(b, r.minutes)
  return b
}

/** 実働時間（時間）＝ 拘束時間 − 休憩 */
export function netHours(s, rules = DEFAULT_BREAKS) {
  const span = spanMinutes(s)
  return (span - breakMinutes(span, rules)) / 60
}
