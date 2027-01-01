// Converts the .NET server's SQLite database into SQL for D1, and lists the photo files to upload.
//   node scripts/export-data.mjs <storage folder> <output folder>
// The output holds family data: keep it outside the repo.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [storage, out] = process.argv.slice(2)
if (!storage || !out) throw new Error('Usage: node scripts/export-data.mjs <storage folder> <output folder>')
const db = new DatabaseSync(join(storage, 'familytree.db'), { readOnly: true })

const literal = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`)
/** EF stores UTC as "2027-01-01 00:00:04.475719". */
const time = (v) => (v ? new Date(v.replace(' ', 'T').replace(/(\.\d{3})\d*$/, '$1') + 'Z').toISOString() : null)
const lower = (v) => v?.toLowerCase() ?? null

const sql = ['PRAGMA defer_foreign_keys = true;']
function table(name, rows) {
  if (rows.length === 0) return
  const columns = Object.keys(rows[0])
  // Small statements: D1 limits each one to 100 KB.
  for (let i = 0; i < rows.length; i += 50) {
    sql.push(`INSERT INTO ${name} (${columns.join(', ')}) VALUES\n${rows.slice(i, i + 50)
      .map((r) => `(${columns.map((c) => literal(r[c])).join(', ')})`).join(',\n')};`)
  }
}
const all = (query) => db.prepare(query).all()

table('people', all('SELECT * FROM People ORDER BY Id').map((p) => ({
  id: p.Id, firstName: p.FirstName, lastName: p.LastName, surnameOverride: p.SurnameOverride, birthYear: p.BirthYear,
  deathYear: p.DeathYear, sex: lower(p.Sex), generation: p.Generation, fatherId: p.FatherId, motherId: p.MotherId,
  godfatherId: p.GodfatherId, godmotherId: p.GodmotherId, address: p.Address, notes: p.Notes, isVisible: p.IsVisible,
  lastEditedBy: p.LastEditedBy, updatedAt: time(p.UpdatedAt),
})))
table('marriages', all('SELECT * FROM Marriages ORDER BY Id').map((m) => ({
  id: m.Id, husbandId: m.HusbandId, wifeId: m.WifeId, position: m.Order, note: m.Note,
})))
const photos = all('SELECT * FROM Photos ORDER BY Id')
table('photos', photos.map((p) => ({
  id: p.Id, fileName: p.FileName, kind: lower(p.Kind), category: lower(p.Category), year: p.Year, description: p.Description,
  isWedding: p.IsWedding, isCommunion: p.IsCommunion, width: p.Width, height: p.Height, uploadedBy: p.UploadedBy, createdAt: time(p.CreatedAt),
})))
table('photoTags', all('SELECT * FROM PhotoTags ORDER BY Id').map((t) => ({ id: t.Id, photoId: t.PhotoId, personId: t.PersonId, polygon: t.Polygon })))
table('messages', all('SELECT * FROM ContactMessages ORDER BY Id').map((m) => ({
  id: m.Id, time: time(m.Time), name: m.Name, email: m.Email, message: m.Message, isRead: m.IsRead,
})))
// Accounts are not copied: they start fresh at each person's first Google sign-in.
table('auditLog', all('SELECT * FROM AuditLog ORDER BY Id').map((a) => ({ id: a.Id, time: time(a.Time), username: a.Username, action: a.Action })))
const s = all('SELECT * FROM Settings')[0]
if (s) sql.push(`UPDATE settings SET siteName = ${literal(s.SiteName)}, headline = ${literal(s.Headline)}, aboutHtml = ${literal(s.AboutHtml)}, adminEmail = ${literal(s.AdminEmail)};`)
sql.push('UPDATE meta SET version = lower(hex(randomblob(8)));')

mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'data.sql'), sql.join('\n') + '\n')

// Same keys as in R2. Smaller copies come from the old server's cache; without one the full photo is served.
const missing = []
for (const p of photos) {
  for (const [size, width, source] of [
    ['full', 0, join(storage, 'photos', p.FileName)],
    ['large', 1600, join(storage, 'photos', 'cache', `${p.Id}_large.jpg`)],
    ['thumb', 400, join(storage, 'photos', 'cache', `${p.Id}_thumb.jpg`)],
  ]) {
    if (p.Width <= width) continue
    if (!existsSync(source)) { missing.push(`${size} of photo ${p.Id}`); continue }
    mkdirSync(join(out, 'photos', size), { recursive: true })
    copyFileSync(source, join(out, 'photos', size, p.FileName))
  }
}
console.log(`data.sql written; ${photos.length} photos. Missing files: ${missing.length ? missing.join(', ') : 'none'}`)
