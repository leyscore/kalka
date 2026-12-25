import { compact } from 'es-toolkit'

import type { SourceChange } from '../protocol'
import type { Edit } from './edits'
import type { CodeElement } from './element'
import { textsBehind, type Place, type Sources } from './texts'

type Utilities = NonNullable<SourceChange['utilities']>

/** A text of classes as its words and the spaces between them. */
const tokens = (text: string) => compact(text.split(/\s+/))

/** The text with classes taken away and added, its other classes and spaces as they were. */
export function changedClasses(text: string, remove: ReadonlySet<string>, add: readonly string[]) {
  const parts = text.split(/(\s+)/)
  const has = new Set(parts)
  const missing = add.filter((token) => !has.has(token))
  let placed = false
  const kept: string[] = []
  for (let at = 0; at < parts.length; at++) {
    if (!remove.has(parts[at])) {
      kept.push(parts[at])
      continue
    }
    // The new classes go where the first of the old ones was.
    if (!placed && missing.length > 0) {
      kept.push(missing.join(' '))
      placed = true
    } else if (kept.length > 0 && /^\s+$/.test(kept[kept.length - 1])) kept.pop()
    else at++
  }
  const joined = kept.join('')
  if (placed || missing.length === 0) return joined
  const space = /\s$/.test(joined) || joined === '' ? '' : ' '
  return `${joined}${space}${missing.join(' ')}`
}

const escaped = (token: string, quote: string | undefined) =>
  quote ? token.replaceAll(quote, `\\${quote}`) : token.replaceAll('"', '&quot;')

/**
 * Where the classes of an element change, or null when no text of the project says them. A class
 * goes where the one it replaces is, which for a component with variants is the variant drawn.
 */
export async function classEdits(
  element: CodeElement,
  file: string,
  { remove, near, add }: Utilities,
  drawn: ReadonlySet<string>,
  sources: Sources
): Promise<(Edit & { file: string })[] | null> {
  const name = element.isVue ? 'class' : 'className'
  if (!element.classes) {
    if (add.length === 0) return null
    const at = element.attributesAt
    const text = ` ${name}="${add.map((token) => escaped(token, undefined)).join(' ')}"`
    return [{ file, start: at, end: at, text }]
  }
  const own = element.classes.said.map((said) => ({ ...said, file }))
  const places = [...own, ...(await textsBehind(element.classes.expressions, file, sources))]
  const read = await Promise.all(
    places.map(async (place) => {
      const has = tokens((await sources.read(place.file)).slice(place.start, place.end))
      return {
        place,
        has,
        share: has.filter((token) => drawn.has(token)).length / (has.length || 1)
      }
    })
  )
  // A text whose classes were not drawn belongs to a variant that is not on the canvas.
  const best = read
    .filter(({ share, has }) => share > 0.5 || has.length === 0)
    .toSorted((one, other) => other.share - one.share || other.has.length - one.has.length)
  const holding = (wanted: readonly string[]) =>
    best.find(({ has }) => wanted.some((token) => has.includes(token)))

  const edits = new Map<Place, { remove: Set<string>; add: string[] }>()
  const at = (place: Place) => {
    const known = edits.get(place) ?? { remove: new Set<string>(), add: [] }
    edits.set(place, known)
    return known
  }
  for (const token of remove) {
    const found = holding([token])
    if (found) at(found.place).remove.add(token)
  }
  const first = holding(remove) ?? holding(near) ?? best.find(({ has }) => has.length > 0)
  const target = first ?? best.find(({ place }) => own.includes(place))
  if (add.length > 0) {
    if (!target) return null
    at(target.place).add.push(...add)
  }
  if (edits.size === 0) return null
  return Promise.all(
    [...edits].map(async ([place, change]) => {
      const text = (await sources.read(place.file)).slice(place.start, place.end)
      const put = change.add.map((token) => escaped(token, place.quote))
      return {
        file: place.file,
        start: place.start,
        end: place.end,
        text: changedClasses(text, change.remove, put)
      }
    })
  )
}
