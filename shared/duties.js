// 担当（シフト表の色丸）。サーバーと画面の両方から使う
export const DUTIES = [
  { id: 'gomi', label: 'ゴミチェ', color: '#1f9d55' },
  { id: 'toire', label: 'トイチェ', color: '#e02424' },
  // 黒（ダークモードでは白っぽく表示。画面の色の設定 --duty-black で切り替え）
  { id: 'sentaku', label: '洗濯', color: 'var(--duty-black, #111827)' },
  { id: 'mop', label: 'モー掃き', color: '#2563eb' },
]
