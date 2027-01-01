import type { FamilyGraph, Person, Sex } from './graph.ts'

/** Genitive ("of X") form of a Polish first name: Jan → Jana, Maria → Marii. */
export function genitive(name: string | null, sex: Sex): string {
  if (!name?.trim()) return name ?? ''
  const lower = name.toLowerCase()
  const cut = (n: number) => name.slice(0, -n)
  if (sex === 'female') {
    if (!lower.endsWith('a')) return name // Miriam, Beatrycze: indeclinable
    return cut(1) + ('ijglk'.includes(lower.at(-2) ?? ' ') ? 'i' : 'y') // Olga → Olgi, Anna → Anny
  }
  if (lower.endsWith('eł')) return cut(2) + 'ła' // Paweł → Pawła
  if (lower.endsWith('ał')) return name + 'a' // Michał → Michała
  if (lower.endsWith('ni')) return name + 'ego' // Antoni → Antoniego
  if (lower.endsWith('y')) return cut(1) + 'ego' // Ignacy → Ignacego
  if (lower.endsWith('ek')) return cut(2) + 'ka' // Marek → Marka
  if (lower.endsWith('er')) return cut(2) + 'ra' // Kacper → Kacpra
  if (lower.endsWith('a')) return cut(1) + 'y' // Kuba → Kuby
  if (lower.endsWith('o')) return cut(1) + 'a' // Bruno → Bruna
  return name + 'a' // Jan → Jana
}

export type StepKind = 'parent' | 'child' | 'spouse'

/** One hop along the path: what the next person is to the previous one. */
export interface Step { kind: StepKind; to: Person }

/** A named relation covering one or more steps, e.g. parent + parent = grandmother. */
export interface Term { pl: string; plGenitive: string; en: string }

function* neighbours(g: FamilyGraph, p: Person): Generator<Step> {
  const f = g.father(p), m = g.mother(p)
  if (f) yield { kind: 'parent', to: f }
  if (m) yield { kind: 'parent', to: m }
  for (const c of g.children(p.id)) yield { kind: 'child', to: c }
  for (const s of g.spouses(p.id)) yield { kind: 'spouse', to: s.spouse }
}

/** Shortest path through parents, children and spouses; null when the two are not connected. */
export function findPath(g: FamilyGraph, from: number, to: number): Step[] | null {
  const start = g.get(from)
  if (!start || !g.get(to)) return null
  if (from === to) return []
  const cameBy = new Map<number, { step: Step; from: number } | null>([[from, null]])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i]!
    for (const step of neighbours(g, current)) {
      if (cameBy.has(step.to.id)) continue
      cameBy.set(step.to.id, { step, from: current.id })
      if (step.to.id === to) {
        const path: Step[] = []
        for (let hop = cameBy.get(to); hop; hop = cameBy.get(hop.from)) path.push(hop.step)
        return path.reverse()
      }
      queue.push(step.to)
    }
  }
  return null
}

const maxPatternLength = 8

/**
 * Turns a path into as few named relations as possible ("father's mother's sister"). Among equal
 * counts the most even split wins, so "grandmother's brother" beats "great-grandfather's son".
 */
export function nameTerms(path: readonly Step[]): Term[] {
  const n = path.length
  // best[i]: cost of naming path[i..]; length is the size of its first term.
  const best: ({ terms: number; squares: number; length: number } | undefined)[] = []
  best[n] = { terms: 0, squares: 0, length: 0 }
  for (let i = n - 1; i >= 0; i--) {
    for (let len = Math.min(maxPatternLength, n - i); len >= 1; len--) {
      const rest = best[i + len]
      if (!rest || !termFor(path.slice(i, i + len))) continue
      const terms = rest.terms + 1, squares = rest.squares + len * len, b = best[i]
      if (!b || terms < b.terms || (terms === b.terms && squares < b.squares)) best[i] = { terms, squares, length: len }
    }
  }
  const result: Term[] = []
  for (let i = 0; i < n; i += best[i]!.length) result.push(termFor(path.slice(i, i + best[i]!.length))!)
  return result
}

const letters = { parent: 'U', child: 'D', spouse: 'S' } as const
const term = (pl: string, plGenitive: string, en: string): Term => ({ pl, plGenitive, en })

function termFor(steps: readonly Step[]): Term | null {
  const pattern = steps.map((s) => letters[s.kind]).join('')
  const female = steps.at(-1)!.to.sex === 'female'
  const pick = (male: Term, fem: Term) => (female ? fem : male)
  switch (pattern) {
    case 'U': return pick(term('ojciec', 'ojca', 'father'), term('matka', 'matki', 'mother'))
    case 'D': return pick(term('syn', 'syna', 'son'), term('córka', 'córki', 'daughter'))
    case 'S': return pick(term('mąż', 'męża', 'husband'), term('żona', 'żony', 'wife'))
    case 'UD': return pick(term('brat', 'brata', 'brother'), term('siostra', 'siostry', 'sister'))
    case 'UUD':
      if (female) return term('ciotka', 'ciotki', 'aunt')
      // Polish distinguishes the father's brother (stryj) from the mother's (wuj).
      return steps[0]!.to.sex === 'male' ? term('stryj', 'stryja', 'uncle') : term('wuj', 'wuja', 'uncle')
    case 'UDD':
      return steps[1]!.to.sex === 'male'
        ? pick(term('bratanek', 'bratanka', 'nephew'), term('bratanica', 'bratanicy', 'niece'))
        : pick(term('siostrzeniec', 'siostrzeńca', 'nephew'), term('siostrzenica', 'siostrzenicy', 'niece'))
    case 'UUDD': return pick(term('kuzyn', 'kuzyna', 'cousin'), term('kuzynka', 'kuzynki', 'cousin'))
    case 'SU': return pick(term('teść', 'teścia', 'father-in-law'), term('teściowa', 'teściowej', 'mother-in-law'))
    case 'DS': return pick(term('zięć', 'zięcia', 'son-in-law'), term('synowa', 'synowej', 'daughter-in-law'))
    case 'UDS': return pick(term('szwagier', 'szwagra', 'brother-in-law'), term('bratowa', 'bratowej', 'sister-in-law'))
    case 'SUD': return pick(term('szwagier', 'szwagra', 'brother-in-law'), term('szwagierka', 'szwagierki', 'sister-in-law'))
  }
  const pra = 'pra'.repeat(pattern.length - 2), great = 'great-'.repeat(pattern.length - 2)
  if (/^U+$/.test(pattern)) {
    return pick(term(`${pra}dziadek`, `${pra}dziadka`, `${great}grandfather`), term(`${pra}babcia`, `${pra}babci`, `${great}grandmother`))
  }
  if (/^D+$/.test(pattern)) {
    return pick(term(`${pra}wnuk`, `${pra}wnuka`, `${great}grandson`), term(`${pra}wnuczka`, `${pra}wnuczki`, `${great}granddaughter`))
  }
  return null
}

/** "Maria to siostra dziadka Jana": the last term first, then genitives back towards `from`. */
export function sentencePl(from: Person, to: Person, terms: readonly Term[]) {
  if (terms.length === 0) return ''
  const parts = [terms.at(-1)!.pl, ...terms.slice(0, -1).reverse().map((t) => t.plGenitive), genitive(from.firstName, from.sex)]
  return `${to.firstName ?? ''} to ${parts.join(' ')}`
}

/** "Maria is Jan's grandfather's sister" */
export function sentenceEn(from: Person, to: Person, terms: readonly Term[]) {
  if (terms.length === 0) return ''
  return `${to.firstName ?? ''} is ${from.firstName ?? ''}'s ${terms.map((t) => t.en).join("'s ")}`
}
