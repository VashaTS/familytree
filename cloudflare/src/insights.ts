import type { Hono } from 'hono'
import { need, pathId, type AppEnv } from './context.ts'
import { comparePl, compareYears, family, graphFor, ref } from './db.ts'
import type { Person, Sex } from './graph.ts'
import { summary } from './people.ts'

const byCount = (a: { count: number }, b: { count: number }) => b.count - a.count

/** Statistics, the year view and the data-quality report. */
export function insightRoutes(app: Hono<AppEnv>) {
  app.get('/api/stats', async (c) => {
    const g = await graphFor(c)
    const lived = g.people.flatMap((p) => {
      const age = p.birthYear !== null && p.deathYear !== null ? p.deathYear - p.birthYear : -1
      return age >= 0 ? [{ p, age }] : []
    })

    // Couples (or single parents) with the most children.
    const couples = new Map<string, { parents: Person[]; count: number }>()
    for (const p of g.people) {
      if (p.fatherId === null && p.motherId === null) continue
      const key = `${p.fatherId},${p.motherId}`, known = couples.get(key)
      if (known) known.count++
      else couples.set(key, { parents: [g.father(p), g.mother(p)].filter((x) => x !== undefined), count: 1 })
    }

    const commonNames = (sex: Sex) => {
      const counts = new Map<string, number>()
      for (const p of g.people) if (p.sex === sex && p.firstName?.trim()) counts.set(p.firstName, (counts.get(p.firstName) ?? 0) + 1)
      return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => byCount(a, b) || comparePl(a.name, b.name)).slice(0, 8)
    }

    const ages = new Map<number, number>()
    for (const { age } of lived) ages.set(age, (ages.get(age) ?? 0) + 1)

    return c.json({
      longestLived: lived.toSorted((a, b) => b.age - a.age || compareYears(a.p.birthYear, b.p.birthYear)).slice(0, 5)
        .map(({ p, age }) => ({ person: ref(g, p), age })),
      mostChildren: [...couples.values()].sort(byCount).slice(0, 5)
        .map((x) => ({ parents: x.parents.map((p) => ref(g, p)), count: x.count })),
      mostGrandchildren: g.people.map((p) => ({ p, count: g.children(p.id).length ? g.countDescendantsAt(p.id, 2) : 0 }))
        .filter((x) => x.count > 0).sort((a, b) => byCount(a, b) || compareYears(a.p.birthYear, b.p.birthYear)).slice(0, 5)
        .map(({ p, count }) => ({ person: ref(g, p), count })),
      commonMaleNames: commonNames('male'),
      commonFemaleNames: commonNames('female'),
      lifespans: [...ages].map(([age, count]) => ({ age, count })).sort((a, b) => a.age - b.age),
      peopleWithLifespan: lived.length,
    })
  })

  app.get('/api/years/:year', async (c) => {
    const year = pathId(c, 'year'), g = await graphFor(c)
    const { results: photos } = await c.env.DB.prepare("SELECT id, year, description FROM photos WHERE kind = 'group' AND year = ? ORDER BY id")
      .bind(year).all()
    const list = (people: Person[]) => people.sort((a, b) => comparePl(a.firstName, b.firstName)).map((p) => summary(g, p))
    return c.json({
      year, photos,
      born: list(g.people.filter((p) => p.birthYear === year)),
      died: list(g.people.filter((p) => p.deathYear === year)),
    })
  })

  app.get('/api/quality', need('manageSite'), async (c) => {
    const g = (await family(c)).all, thisYear = new Date().getUTCFullYear()
    const born = g.people.filter((p) => p.birthYear !== null)
    return c.json({
      unknownNames: g.people.filter((p) => p.firstName === null || p.lastName === null).map((p) => ref(g, p)),
      probablyDeceased: born.filter((p) => p.deathYear === null && thisYear - p.birthYear! > 95)
        .sort((a, b) => compareYears(a.birthYear, b.birthYear)).map((p) => ({ person: ref(g, p), age: thisYear - p.birthYear! })),
      unusualParentAge: born.flatMap((child) => [g.father(child), g.mother(child)].flatMap((parent) => {
        const age = parent?.birthYear == null ? null : child.birthYear! - parent.birthYear
        return age !== null && (age < 16 || age > 60) ? [{ parent: ref(g, parent!), child: ref(g, child), age }] : []
      })).sort((a, b) => a.age - b.age),
      parentDiedBeforeBirth: born.flatMap((child) => [g.mother(child), g.father(child)]
        // A father can die up to a year before the birth; a mother cannot.
        .filter((p) => p?.deathYear != null && p.deathYear < child.birthYear! - (p.sex === 'male' ? 1 : 0))
        .map((p) => ({ parent: ref(g, p!), child: ref(g, child) }))),
      generationMismatch: g.people.filter((p) => p.sex === 'male').flatMap((h) => g.spouses(h.id)
        .filter((s) => s.spouse.generation !== h.generation)
        .map((s) => ({ husband: ref(g, h), wife: ref(g, s.spouse), husbandGeneration: h.generation, wifeGeneration: s.spouse.generation }))),
      hidden: g.people.filter((p) => !p.isVisible).map((p) => ref(g, p)),
    })
  })
}
