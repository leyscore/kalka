import { parseIconName, type IconProvider } from './provider'

/**
 * Style words sets add to an icon's name, such as Phosphor's `-bold` or Hugeicons' `-01`. Taken
 * off, the rest is the icon's subject, which other sets usually name the same way.
 */
const STYLE_SUFFIX =
  /-(?:outline|outlined|line|linear|bold|fill|filled|solid|duotone|twotone|thin|light|regular|rounded|round|sharp|broken|bulk|stroke|mini|micro|alt|\d+)$/

/** An icon's subject: its name in its set without style words, such as `trash` for `trash-2`. */
export function iconSubject(iconName: string): string {
  let subject = iconName
  for (let next = subject.replace(STYLE_SUFFIX, ''); next !== subject && next.length > 0;) {
    subject = next
    next = subject.replace(STYLE_SUFFIX, '')
  }
  return subject
}

/**
 * The icons of a set by subject, each the plainest name for it: the subject itself when the set
 * has it, else the shortest name that reduces to it.
 */
export function indexIconSet(names: readonly string[]): Map<string, string> {
  const bySubject = new Map<string, string>()
  for (const name of names) {
    const parsed = parseIconName(name)
    if (!parsed) continue
    const subject = iconSubject(parsed.iconName)
    const current = bySubject.get(subject)
    if (!current || name.length < current.length) bySubject.set(subject, name)
  }
  return bySubject
}

/**
 * The icon of the set `index` that stands for `name`, found by name alone: the set's plainest icon
 * with the same subject; null when the set names it differently.
 */
export function matchIconByName(
  name: string,
  prefix: string,
  index: Map<string, string>
): string | null {
  const parsed = parseIconName(name)
  if (!parsed) return null
  if (parsed.prefix === prefix) return name
  return index.get(iconSubject(parsed.iconName)) ?? null
}

/**
 * The icon of the set `prefix` for each of `names`: by name when the set names it the same way,
 * else the set's first search result for the icon's subject (Iconify searches tags too, so
 * `search` finds Phosphor's `magnifying-glass`). Names with no counterpart are left out.
 */
export async function matchIconSet(
  provider: IconProvider,
  names: readonly string[],
  prefix: string
): Promise<Map<string, string>> {
  const index = indexIconSet(await provider.browse(prefix))
  const matches = new Map<string, string>()
  const unmatched: string[] = []
  for (const name of names) {
    const match = matchIconByName(name, prefix, index)
    if (match) matches.set(name, match)
    else unmatched.push(name)
  }
  await Promise.all(
    unmatched.map(async (name) => {
      const parsed = parseIconName(name)
      if (!parsed) return
      const query = iconSubject(parsed.iconName).replaceAll('-', ' ')
      const found = await provider.search(query, { prefix, limit: 1 }).catch(() => null)
      const first = found?.icons.at(0)
      if (first?.startsWith(`${prefix}:`)) matches.set(name, first)
    })
  )
  return matches
}
