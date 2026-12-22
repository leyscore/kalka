import { compact } from 'es-toolkit/array'

import type { DesignElement } from '../types'

/** An element as selectors see it, linked to the one around it. */
export interface Subject {
  tag: string
  id: string | undefined
  classes: ReadonlySet<string>
  parent: Subject | null
}

export function subjectOf({ tagName, attrs }: DesignElement, parent: Subject | null): Subject {
  const written = Object.hasOwn(attrs, 'class') ? attrs.class.split(/\s+/) : []
  return {
    tag: tagName.toLowerCase(),
    id: Object.hasOwn(attrs, 'id') ? attrs.id : undefined,
    classes: new Set(compact(written)),
    parent
  }
}

/** The tests on one element, as in `button#save.primary`. An empty one accepts any element. */
interface Compound {
  tag: string
  id: string | undefined
  classes: string[]
}

/** A selector ready to be tested, from the element it styles outwards. */
export interface Selector {
  target: Compound
  /** What must be around the target, the closest first. */
  around: Compound[]
  /** Whether each has to be the direct parent (`>`) rather than anywhere around. */
  direct: boolean
  specificity: number
}

const ID = /#([\w-]+)/g
const CLASS = /\.([\w-]+)/g

/** Reads one compound. Pseudo-classes and attribute tests need a browser, so it takes neither. */
function parseCompound(text: string): Compound | null {
  if (/[:[\s]/.test(text)) return null
  const [id] = Array.from(text.matchAll(ID), ([, name]) => name)
  const classes = Array.from(text.matchAll(CLASS), ([, name]) => name)
  const tag = text.replaceAll(ID, '').replaceAll(CLASS, '').toLowerCase()
  return { tag, id, classes }
}

function specificityOf(selector: string, parts: string[]): number {
  const count = (pattern: RegExp) => Array.from(selector.matchAll(pattern)).length
  const tags = parts.filter((part) => /^[^.#]/.test(part)).length
  return count(ID) * 100 + count(CLASS) * 10 + tags
}

/**
 * Compiles a selector made of tags, ids and classes, nested by spaces or by `>` but not by both.
 * Null for any other, which without a browser matches nothing.
 */
export function parseSelector(text: string): Selector | null {
  const direct = text.includes('>')
  const parts = direct ? text.split('>').map((part) => part.trim()) : text.split(/\s+/)
  if (!parts.at(-1)) return null
  const compounds: Compound[] = []
  for (const part of parts) {
    const compound = parseCompound(part)
    if (!compound) return null
    compounds.unshift(compound)
  }
  const [target, ...around] = compounds
  return { target, around, direct, specificity: specificityOf(text, parts) }
}

const accepts = ({ tag, id, classes }: Compound, subject: Subject) =>
  (tag === '' || tag === subject.tag) &&
  (id === undefined || id === subject.id) &&
  classes.every((name) => subject.classes.has(name))

function closest(compound: Compound, from: Subject | null): Subject | null {
  let subject = from
  while (subject && !accepts(compound, subject)) subject = subject.parent
  return subject
}

export function matches({ target, around, direct }: Selector, subject: Subject): boolean {
  if (!accepts(target, subject)) return false
  let ancestor = subject.parent
  for (const compound of around) {
    // Taking the closest one that fits leaves the most ancestors to the compounds further out.
    const found = direct ? ancestor : closest(compound, ancestor)
    if (!found || !accepts(compound, found)) return false
    ancestor = found.parent
  }
  return true
}

/**
 * Things filed under a selector each, found by element without trying every selector: one is
 * filed by the rarest name its target asks for, and an element looks up only the names it has.
 */
export class SelectorIndex<Entry> {
  readonly #byName = new Map<string, Array<{ selector: Selector; entry: Entry }>>()

  add(selector: Selector, entry: Entry): void {
    const { id, classes, tag } = selector.target
    const [first] = classes
    let name = tag
    if (id !== undefined) name = `#${id}`
    else if (classes.length > 0) name = `.${first}`
    const filed = this.#byName.get(name)
    if (filed) filed.push({ selector, entry })
    else this.#byName.set(name, [{ selector, entry }])
  }

  /** The entries whose selector matches, in no particular order. */
  find(subject: Subject): Entry[] {
    const names = [subject.tag, ...Array.from(subject.classes, (name) => `.${name}`)]
    if (subject.id !== undefined) names.push(`#${subject.id}`)
    return names.flatMap((name) =>
      (this.#byName.get(name) ?? [])
        .filter(({ selector }) => matches(selector, subject))
        .map(({ entry }) => entry)
    )
  }
}
