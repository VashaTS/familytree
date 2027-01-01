export type Sex = 'male' | 'female'

export interface Person {
  id: number
  firstName: string | null
  lastName: string | null
  surnameOverride: string | null
  birthYear: number | null
  deathYear: number | null
  sex: Sex
  generation: number
  fatherId: number | null
  motherId: number | null
  godfatherId: number | null
  godmotherId: number | null
  address: string | null
  notes: string | null
  isVisible: number
  lastEditedBy: string | null
  updatedAt: string | null
}

export interface Marriage {
  husbandId: number
  wifeId: number
  position: number
  note: string | null
}

export interface SpouseLink {
  spouse: Person
  marriage: Marriage
}

const none: readonly never[] = []

function add<T>(map: Map<number, T[]>, key: number, value: T) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Oldest first, unknown years last; same year by first name. */
function byBirth(a: Person, b: Person) {
  const c = (a.birthYear ?? Infinity) - (b.birthYear ?? Infinity)
  if (c) return Number.isNaN(c) ? 0 : c
  const x = a.firstName ?? '', y = b.firstName ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * The whole family held in memory: a family tree has at most a few thousand people, so walking
 * relations here is far cheaper than a query per person. Shared between requests; treat as read-only.
 */
export class FamilyGraph {
  private readonly byId = new Map<number, Person>()
  private readonly childrenOf = new Map<number, Person[]>()
  private readonly godchildrenOf = new Map<number, Person[]>()
  private readonly spousesOf = new Map<number, SpouseLink[]>()

  constructor(readonly people: readonly Person[], marriages: readonly Marriage[]) {
    for (const p of people) this.byId.set(p.id, p)
    for (const p of people) {
      if (this.get(p.fatherId)) add(this.childrenOf, p.fatherId!, p)
      if (this.get(p.motherId)) add(this.childrenOf, p.motherId!, p)
      if (this.get(p.godfatherId)) add(this.godchildrenOf, p.godfatherId!, p)
      if (this.get(p.godmotherId)) add(this.godchildrenOf, p.godmotherId!, p)
    }
    for (const list of this.childrenOf.values()) list.sort(byBirth)
    for (const list of this.godchildrenOf.values()) list.sort(byBirth)
    for (const m of [...marriages].sort((a, b) => a.position - b.position)) {
      const h = this.get(m.husbandId), w = this.get(m.wifeId)
      if (!h || !w) continue
      add(this.spousesOf, h.id, { spouse: w, marriage: m })
      add(this.spousesOf, w.id, { spouse: h, marriage: m })
    }
  }

  get(id: number | null | undefined) {
    return id == null ? undefined : this.byId.get(id)
  }
  father(p: Person) { return this.get(p.fatherId) }
  mother(p: Person) { return this.get(p.motherId) }
  children(id: number): readonly Person[] { return this.childrenOf.get(id) ?? none }
  godchildren(id: number): readonly Person[] { return this.godchildrenOf.get(id) ?? none }
  spouses(id: number): readonly SpouseLink[] { return this.spousesOf.get(id) ?? none }

  /** Distinct descendants exactly `depth` generations down (2 = grandchildren). */
  countDescendantsAt(id: number, depth: number) {
    let level = new Set([id])
    for (let i = 0; i < depth && level.size > 0; i++) {
      const next = new Set<number>()
      for (const p of level) for (const c of this.children(p)) next.add(c.id)
      level = next
    }
    return level.size
  }

  isDescendant(candidate: number, ancestor: number) {
    const stack = [ancestor], seen = new Set<number>()
    while (stack.length > 0) {
      for (const child of this.children(stack.pop()!)) {
        if (child.id === candidate) return true
        if (!seen.has(child.id)) {
          seen.add(child.id)
          stack.push(child.id)
        }
      }
    }
    return false
  }

  /**
   * The surname to display. Married women show their latest husband's surname with the maiden
   * name in brackets, unless an explicit override is stored.
   */
  displaySurname(p: Person): string | null {
    if (p.surnameOverride?.trim()) return p.surnameOverride
    if (p.sex === 'female') {
      const married = this.spouses(p.id).at(-1)?.spouse.lastName
      if (married != null && married !== p.lastName) {
        return p.lastName === null ? married : `${married} (${p.lastName})`
      }
    }
    return p.lastName
  }
}
