import type { Ctx } from './context.ts'
import { can } from './context.ts'
import { FamilyGraph, type Marriage, type Person } from './graph.ts'

export type PhotoKind = 'portrait' | 'group'
export const photoCategories = ['weddings', 'anniversaries', 'communions'] as const

export interface PhotoRow {
  id: number
  fileName: string
  kind: PhotoKind
  category: (typeof photoCategories)[number] | null
  year: number | null
  description: string | null
  isWedding: number
  isCommunion: number
  width: number
  height: number
}

interface Family {
  version: string
  all: FamilyGraph
  visible: FamilyGraph
  photoCount: number
  /** Latest portrait per person, for charts. */
  portraits: ReadonlyMap<number, number>
}

// Kept between requests in the same server instance. Every request reads meta.version (one row) and
// reloads only when someone changed something, so a page view does not read the whole database.
let cached: Family | undefined

export async function family(c: Ctx): Promise<Family> {
  if (cached?.version === c.var.version) return cached
  // One batch is one transaction, so the version matches the rows.
  const [meta, people, marriages, count, portraits] = await c.env.DB.batch<any>([
    c.env.DB.prepare('SELECT version FROM meta'),
    c.env.DB.prepare('SELECT * FROM people ORDER BY id'),
    c.env.DB.prepare('SELECT husbandId, wifeId, position, note FROM marriages ORDER BY id'),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM photos'),
    c.env.DB.prepare(`SELECT t.personId, p.id FROM photos p JOIN photoTags t ON t.photoId = p.id
      WHERE p.kind = 'portrait' ORDER BY p.year, p.id`),
  ])
  const rows = people!.results as Person[], links = marriages!.results as Marriage[]
  cached = {
    version: meta!.results[0].version,
    all: new FamilyGraph(rows, links),
    visible: new FamilyGraph(rows.filter((p) => p.isVisible), links),
    photoCount: count!.results[0].n,
    portraits: new Map(portraits!.results.map((r) => [r.personId, r.id])), // the last (newest) one wins
  }
  return cached
}

/** The family as this user may see it. */
export async function graphFor(c: Ctx) {
  const f = await family(c)
  return can(c, 'viewHidden') ? f.all : f.visible
}

export const now = () => new Date().toISOString()

/** Put this in the same batch as any change to people, marriages, photos or tags. */
export const touch = (db: D1Database) => db.prepare('UPDATE meta SET version = lower(hex(randomblob(8)))')

export const audit = (db: D1Database, username: string, action: string) =>
  db.prepare('INSERT INTO auditLog (time, username, action) VALUES (?, ?, ?)').bind(now(), username, action)

// ----- What the API sends -----

export const ref = (g: FamilyGraph, p: Person) => ({
  id: p.id, firstName: p.firstName, lastName: g.displaySurname(p), birthYear: p.birthYear, deathYear: p.deathYear,
  sex: p.sex, isVisible: !!p.isVisible,
})
export const refOrNull = (g: FamilyGraph, p: Person | undefined) => (p ? ref(g, p) : null)

// ----- Sorting and searching -----

const collator = new Intl.Collator('pl', { sensitivity: 'accent' })
/** Polish alphabetical order, unknown names first. */
export const comparePl = (a: string | null, b: string | null) =>
  a === null || b === null ? Number(a !== null) - Number(b !== null) : collator.compare(a, b)
/** Ascending, unknown years first. */
export const compareYears = (a: number | null, b: number | null) => (a ?? -1) - (b ?? -1)

/** Lower-case without diacritics, so "lukasz" finds "Łukasz". */
export const normalize = (s: string | null | undefined) =>
  (s ?? '').trim().toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/\p{Mn}/gu, '')
