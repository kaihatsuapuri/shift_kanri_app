// データベースのバックアップ（動かしたままで安全にコピーする）
//   node scripts/backup.cjs            … data/backup/shift-YYYYMMDD.db を作る（30日より古いものは削除）
//   Docker の場合: docker exec shift-kanri node scripts/backup.cjs
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const src = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'shift.db')
const dir = process.env.BACKUP_DIR || path.join(path.dirname(src), 'backup')
const keepDays = Number(process.env.BACKUP_KEEP_DAYS || 30)

fs.mkdirSync(dir, { recursive: true })
const d = new Date()
const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
const dest = path.join(dir, `shift-${stamp}.db`)
fs.rmSync(dest, { force: true })
new DatabaseSync(src).exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`)

for (const f of fs.readdirSync(dir)) {
  const p = path.join(dir, f)
  if (/^shift-\d{8}\.db$/.test(f) && Date.now() - fs.statSync(p).mtimeMs > keepDays * 86400000) fs.rmSync(p)
}
console.log('バックアップしました: ' + dest)
