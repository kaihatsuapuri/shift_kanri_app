// ポジション（店長が10段階でスキルを割り振る）。サーバーと画面の両方から使う
export const POSITIONS = [
  { id: 'kitchen', label: 'キッチン', short: 'キ', color: '#d97706' },
  { id: 'drink', label: 'ドリンク', short: 'ド', color: '#0891b2' },
  { id: 'hall', label: 'ホール', short: 'ホ', color: '#7c3aed' },
  // 裏で在庫などを管理する人
  { id: 'back', label: '裏（在庫）', short: '裏', color: '#be185d' },
]
export const SKILL_MAX = 10
