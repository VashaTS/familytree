import type { Hono } from 'hono'
import { bad, int, need, notFound, pathId, queryInt, readJson, text, userName, type AppEnv, type Json } from './context.ts'
import { audit, comparePl, compareYears, family, graphFor, normalize, now, ref, refOrNull, touch, type PhotoRow } from './db.ts'
import type { FamilyGraph, Person, Sex } from './graph.ts'
import { deletePhotoFiles } from './photos.ts'
import { findPath, genitive, nameTerms, sentenceEn, sentencePl } from './relationship.ts'

const parentName = (p: Person | undefined) =>
  p ? { id: p.id, firstName: p.firstName, firstNameGenitive: genitive(p.firstName, p.sex) } : null

export const summary = (g: FamilyGraph, p: Person) =>
  ({ person: ref(g, p), father: parentName(g.father(p)), mother: parentName(g.mother(p)), address: p.address })

const editable = ['firstName', 'lastName', 'surnameOverride', 'birthYear', 'deathYear', 'sex', 'generation', 'fatherId', 'motherId',
  'godfatherId', 'godmotherId', 'address', 'notes', 'isVisible'] as const
type PersonInput = Pick<Person, (typeof editable)[number]>
interface SpouseInput { personId: number; note: string | null }

export function peopleRoutes(app: Hono<AppEnv>) {
  app.get('/api/people/search', async (c) => {
    const g = await graphFor(c)
    const max = queryInt(c, 'limit', 200, 1, 500)
    const q = normalize(c.req.query('q'))
    let hits: Person[]
    if (q) {
      // Autocomplete: every word must start a word of "first last displayed-surname".
      const words = q.split(/\s+/)
      hits = g.people.filter((p) => {
        const hay = normalize(`${p.firstName ?? ''} ${p.lastName ?? ''} ${g.displaySurname(p) ?? ''}`).split(/\s+/)
        return words.every((w) => hay.some((h) => h.startsWith(w)))
      })
    } else {
      const first = normalize(c.req.query('first')), last = normalize(c.req.query('last'))
      if (!first && !last) return c.json([])
      const exact = c.req.query('exact') === 'true'
      const match = (value: string | null, wanted: string) =>
        !wanted || (exact ? normalize(value) === wanted : normalize(value).includes(wanted))
      hits = g.people.filter((p) => match(p.firstName, first) && (match(p.lastName, last) || match(g.displaySurname(p), last)))
    }
    hits.sort((a, b) => comparePl(a.firstName, b.firstName) || comparePl(a.lastName, b.lastName) || compareYears(a.birthYear, b.birthYear))
    return c.json(hits.slice(0, max).map((p) => summary(g, p)))
  })

  app.get('/api/people/:id', async (c) => {
    const id = pathId(c), g = await graphFor(c), p = g.get(id)
    if (!p) throw notFound()
    const { results: photos } = await c.env.DB.prepare(`SELECT p.* FROM photoTags t JOIN photos p ON p.id = t.photoId
      WHERE t.personId = ? ORDER BY p.year DESC, p.id DESC`).bind(id).all<PhotoRow>()
    const { fatherId, motherId, godfatherId, godmotherId, ...own } = p
    return c.json({
      person: { ...own, displaySurname: g.displaySurname(p), isVisible: !!p.isVisible },
      father: refOrNull(g, g.get(fatherId)),
      mother: refOrNull(g, g.get(motherId)),
      godfather: refOrNull(g, g.get(godfatherId)),
      godmother: refOrNull(g, g.get(godmotherId)),
      spouses: g.spouses(id).map((s) => ({ person: ref(g, s.spouse), note: s.marriage.note, order: s.marriage.position })),
      children: g.children(id).map((x) => ref(g, x)),
      godchildren: g.godchildren(id).map((x) => ref(g, x)),
      grandchildrenCount: g.countDescendantsAt(id, 2),
      greatGrandchildrenCount: g.countDescendantsAt(id, 3),
      portraits: photos.filter((x) => x.kind === 'portrait')
        .map((x) => ({ id: x.id, year: x.year, isWedding: !!x.isWedding, isCommunion: !!x.isCommunion })),
      groupPhotos: photos.filter((x) => x.kind === 'group').sort((a, b) => compareYears(a.year, b.year))
        .map((x) => ({ id: x.id, year: x.year, description: x.description })),
    })
  })

  app.get('/api/people/:id/ancestors', async (c) => {
    const g = await graphFor(c), { portraits } = await family(c), p = g.get(pathId(c))
    if (!p) throw notFound()
    const depth = queryInt(c, 'generations', 4, 1, 7)
    const build = (x: Person, level: number): unknown => {
      const f = level < depth ? g.father(x) : undefined, m = level < depth ? g.mother(x) : undefined
      return {
        person: ref(g, x), portraitId: portraits.get(x.id) ?? null,
        father: f ? build(f, level + 1) : null, mother: m ? build(m, level + 1) : null,
      }
    }
    return c.json(build(p, 1) as object)
  })

  app.get('/api/people/:id/descendants', async (c) => {
    const g = await graphFor(c), p = g.get(pathId(c))
    if (!p) throw notFound()
    const depth = queryInt(c, 'generations', 3, 1, 10)
    const build = (x: Person, level: number): unknown => ({
      person: ref(g, x), spouses: g.spouses(x.id).map((s) => ref(g, s.spouse)),
      children: level < depth ? g.children(x.id).map((k) => build(k, level + 1)) : [],
    })
    return c.json(build(p, 0) as object)
  })

  app.get('/api/relationship', async (c) => {
    const g = await graphFor(c)
    const from = g.get(Number(c.req.query('from'))), to = g.get(Number(c.req.query('to')))
    if (!from || !to) throw notFound()
    const path = findPath(g, from.id, to.id), terms = path && nameTerms(path)
    return c.json({
      from: ref(g, from), to: ref(g, to), found: path !== null,
      path: path?.map((s) => ({ kind: s.kind, person: ref(g, s.to) })) ?? null,
      terms: terms?.map((t) => ({ pl: t.pl, en: t.en })) ?? null,
      sentencePl: terms && sentencePl(from, to, terms), sentenceEn: terms && sentenceEn(from, to, terms),
    })
  })

  app.post('/api/people', need('personAdd'), async (c) => {
    const db = c.env.DB, g = (await family(c)).all
    const { person, spouses } = readPerson(await readJson(c), null, g)
    const columns = [...editable, 'lastEditedBy', 'updatedAt']
    // AUTOINCREMENT ids only grow and a batch is one transaction, so MAX(id) is the row just added.
    const added = '(SELECT MAX(id) FROM people)'
    const results = await db.batch<{ id: number }>([
      db.prepare(`INSERT INTO people (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) RETURNING id`)
        .bind(...editable.map((k) => person[k]), userName(c), now()),
      ...(spouses ?? []).map((s, i) => {
        const [husband, wife] = person.sex === 'male' ? [added, '?1'] : ['?1', added]
        return db.prepare(`INSERT INTO marriages (husbandId, wifeId, position, note) VALUES (${husband}, ${wife}, ?2, ?3)`)
          .bind(s.personId, person.sex === 'male' ? i + 1 : 1, s.note)
      }),
      db.prepare(`INSERT INTO auditLog (time, username, action) VALUES (?, ?, ? || ${added} || ')')`)
        .bind(now(), userName(c), `Added ${fullName(person)} (#`),
      touch(db),
    ])
    return c.json({ id: results[0]!.results[0]!.id }, 201)
  })

  app.put('/api/people/:id', need('personEdit'), async (c) => {
    const db = c.env.DB, id = pathId(c), g = (await family(c)).all
    if (!g.get(id)) throw notFound()
    const { person, spouses } = readPerson(await readJson(c), id, g)
    const before = g.spouses(id)
    await db.batch([
      db.prepare(`UPDATE people SET ${editable.map((k) => `${k} = ?`).join(', ')}, lastEditedBy = ?, updatedAt = ? WHERE id = ?`)
        .bind(...editable.map((k) => person[k]), userName(c), now(), id),
      // The list replaces this person's marriages, in order.
      ...(spouses ? [db.prepare('DELETE FROM marriages WHERE husbandId = ?1 OR wifeId = ?1').bind(id)] : []),
      ...(spouses ?? []).map((s, i) => {
        const male = person.sex === 'male'
        // For a wife, keep the husband's own numbering of his marriages.
        const position = male ? i + 1 : before.find((b) => b.spouse.id === s.personId)?.marriage.position ?? 1
        return db.prepare('INSERT INTO marriages (husbandId, wifeId, position, note) VALUES (?, ?, ?, ?)')
          .bind(male ? id : s.personId, male ? s.personId : id, position, s.note)
      }),
      audit(db, userName(c), `Edited ${fullName(person)} (#${id})`),
      touch(db),
    ])
    return c.body(null, 204)
  })

  app.delete('/api/people/:id', need('personDelete'), async (c) => {
    const db = c.env.DB, id = pathId(c), p = (await family(c)).all.get(id)
    if (!p) throw notFound()
    // Portraits that show only this person go with them.
    const [portraits] = await db.batch<{ fileName: string }>([
      db.prepare(`DELETE FROM photos WHERE kind = 'portrait' AND id IN (SELECT photoId FROM photoTags WHERE personId = ?1)
        AND NOT EXISTS (SELECT 1 FROM photoTags t WHERE t.photoId = photos.id AND t.personId <> ?1) RETURNING fileName`).bind(id),
      db.prepare('DELETE FROM people WHERE id = ?').bind(id),
      audit(db, userName(c), `Deleted ${fullName(p)} (#${id})`),
      touch(db),
    ])
    await deletePhotoFiles(c, portraits!.results.map((x) => x.fileName))
    return c.body(null, 204)
  })

  // ----- Wedding dates left to fill in -----

  app.get('/api/marriages/undated', need('personEdit'), async (c) => {
    const g = await graphFor(c)
    const { results } = await c.env.DB.prepare(`SELECT t.personId, MIN(p.year) AS year FROM photos p JOIN photoTags t ON t.photoId = p.id
      WHERE p.kind = 'portrait' AND p.isWedding = 1 AND p.year IS NOT NULL GROUP BY t.personId`).all<{ personId: number; year: number }>()
    const years = new Map(results.map((r) => [r.personId, r.year]))
    // With several marriages we cannot tell which wedding the photo shows.
    const photoYear = (p: Person) => (g.spouses(p.id).length === 1 ? years.get(p.id) ?? null : null)
    return c.json(g.people.filter((p) => p.sex === 'male').flatMap((h) => g.spouses(h.id)
      .filter((s) => s.marriage.husbandId === h.id && !s.marriage.note?.trim())
      .map((s) => ({
        husband: ref(g, h), wife: ref(g, s.spouse), weddingPhotoYear: photoYear(h) ?? photoYear(s.spouse),
        firstChildYear: g.children(h.id).find((k) => k.motherId === s.spouse.id && k.birthYear !== null)?.birthYear ?? null,
      }))))
  })

  app.put('/api/marriages/:husbandId/:wifeId', need('personEdit'), async (c) => {
    const db = c.env.DB, g = await graphFor(c)
    const note = text((await readJson(c)).note, 'The wedding date', 60)
    if (!note) throw bad('Enter a wedding date.')
    const h = g.get(pathId(c, 'husbandId')), w = g.get(pathId(c, 'wifeId'))
    if (!h || !w || !g.spouses(h.id).some((s) => s.marriage.husbandId === h.id && s.spouse.id === w.id)) throw notFound()
    await db.batch([
      db.prepare('UPDATE marriages SET note = ? WHERE husbandId = ? AND wifeId = ?').bind(note, h.id, w.id),
      audit(db, userName(c), `Set wedding date of ${fullName(h)} (#${h.id}) and ${fullName(w)} (#${w.id}): ${note}`),
      touch(db),
    ])
    return c.body(null, 204)
  })
}

const fullName = (p: Pick<Person, 'firstName' | 'lastName'>) => `${p.firstName ?? '?'} ${p.lastName ?? '?'}`

/** Checks the form against the rest of the family. `id` is null for a new person. */
function readPerson(body: Json, id: number | null, g: FamilyGraph): { person: PersonInput; spouses: SpouseInput[] | null } {
  const sex = body.sex
  if (sex !== 'male' && sex !== 'female') throw bad('Choose the sex.')
  const person: PersonInput = {
    firstName: text(body.firstName, 'The first name', 60),
    lastName: text(body.lastName, 'The surname', 80),
    surnameOverride: text(body.surnameOverride, 'The surname', 80),
    birthYear: int(body.birthYear, 'The birth year'),
    deathYear: int(body.deathYear, 'The death year'),
    sex,
    generation: int(body.generation, 'The generation') ?? 0,
    fatherId: int(body.fatherId, 'The father'),
    motherId: int(body.motherId, 'The mother'),
    godfatherId: int(body.godfatherId, 'The godfather'),
    godmotherId: int(body.godmotherId, 'The godmother'),
    address: text(body.address, 'The address', 200),
    notes: text(body.notes, 'The notes', 20000),
    isVisible: body.isVisible === false ? 0 : 1,
  }
  const thisYear = new Date().getUTCFullYear(), { birthYear, deathYear } = person
  if (birthYear !== null && (birthYear < 1000 || birthYear > thisYear)) throw bad(`The birth year must be between 1000 and ${thisYear}.`)
  if (deathYear !== null && (deathYear > thisYear || deathYear < (birthYear ?? 1000)))
    throw bad('The death year must be after the birth year and not in the future.')
  // Some old records have generation -1, so keep accepting the value a person already has.
  if ((person.generation < 0 || person.generation > 50) && person.generation !== g.get(id)?.generation)
    throw bad('The generation number is out of range.')

  const checkParent = (parentId: number | null, wanted: Sex, label: string) => {
    if (parentId === null) return
    if (parentId === id) throw bad(`A person cannot be their own ${label}.`)
    const parent = g.get(parentId)
    if (!parent) throw bad(`The chosen ${label} does not exist.`)
    if (parent.sex !== wanted) throw bad(`The chosen ${label} has the wrong sex.`)
    if (parent.birthYear !== null && birthYear !== null && parent.birthYear >= birthYear) throw bad(`The ${label} must be born before the child.`)
    if (id !== null && g.isDescendant(parent.id, id)) throw bad(`The chosen ${label} is a descendant of this person.`)
  }
  checkParent(person.fatherId, 'male', 'father')
  checkParent(person.motherId, 'female', 'mother')
  if (person.godfatherId !== null && g.get(person.godfatherId)?.sex !== 'male') throw bad('The godfather must be a man.')
  if (person.godmotherId !== null && g.get(person.godmotherId)?.sex !== 'female') throw bad('The godmother must be a woman.')

  if (body.spouses == null) return { person, spouses: null }
  if (!Array.isArray(body.spouses)) throw bad('The marriages are not valid.')
  const spouses = new Map<number, SpouseInput>()
  for (const s of body.spouses as (Json | null)[]) {
    const spouse = g.get(int(s?.personId, 'The spouse'))
    if (!spouse) throw bad('A chosen spouse does not exist.')
    if (spouse.id === id) throw bad('A person cannot marry themselves.')
    if (spouse.sex === sex) throw bad('Spouses are stored as husband and wife, so they need opposite sexes.')
    if (!spouses.has(spouse.id)) spouses.set(spouse.id, { personId: spouse.id, note: text(s?.note, 'A marriage note', 60) })
  }
  return { person, spouses: [...spouses.values()] }
}

