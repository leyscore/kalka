/** The set an icon name such as `lucide:house` belongs to, by prefix. */
export function iconPrefix(name: string): string {
  return name.slice(0, name.indexOf(':'))
}

export interface IconSection {
  kind: 'placed' | 'recent' | 'set'
  names: string[]
}

export interface BrowsedIcons {
  /** The set being browsed, by prefix; null for every set, which lists no icons of its own. */
  set: string | null
  placed: readonly string[]
  recent: readonly string[]
  all: readonly string[]
}

/**
 * What the picker shows before a query: the chosen set's icons already placed in the file, then
 * those picked lately, then the rest of the set. Each icon shows once, and empty sections not.
 */
export function browseSections({ set, placed, recent, all }: BrowsedIcons): IconSection[] {
  const known = new Set<string>()
  const section = (kind: IconSection['kind'], candidates: readonly string[]): IconSection => {
    const names = candidates.filter((name) => !known.has(name))
    for (const name of names) known.add(name)
    return { kind, names }
  }
  const inSet = (name: string) => set === null || iconPrefix(name) === set
  return [
    section('placed', placed.filter(inSet)),
    section('recent', recent.filter(inSet)),
    section('set', all)
  ].filter(({ names }) => names.length > 0)
}
