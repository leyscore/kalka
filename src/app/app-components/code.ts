import { isEqual } from 'es-toolkit'

import { writtenSource, type WrittenHTML } from '@kalka/scene-graph'

/** The attributes the app's elements carry, each naming a place in its files. */
const MARK = /^data-kalka-at-(\d+)$/
const MARKS = / data-kalka-at-\d+(?:="")?/g

/** Which places of the app's files each element was drawn from, the innermost first. */
export type ElementMarks = ReadonlyMap<number, number[]>

export interface MarkedCode {
  html: string
  marks: ElementMarks
}

/** A component's HTML as the document keeps it, and what its marks said. */
export function readMarks(drawn: string): MarkedCode {
  const marks = new Map<number, number[]>()
  const source = writtenSource({ html: drawn })
  for (const { id, kind } of source?.outline() ?? []) {
    if (kind === 'text' || kind === 'other') continue
    const names = Object.keys(source?.element(id)?.attributes ?? {})
    const own = names.flatMap((name) => MARK.exec(name)?.[1] ?? []).map(Number)
    if (own.length > 0) marks.set(id, own)
  }
  return { html: drawn.replace(MARKS, ''), marks }
}

/** The marks by the ids a document gives the elements of the code, which are by order at first. */
export function marksIn({ ids }: WrittenHTML, marks: ElementMarks): ElementMarks {
  return ids ? new Map(Array.from(marks, ([at, own]) => [ids[at], own])) : marks
}

/** What an edit on the canvas changed of an element: its own style, or words in it. */
export interface ElementEdit {
  element: number
  /** The element in the edited code that shows it, when that is another one. */
  shownBy?: number
  style?: { before: string; after: string }
  words?: { from: string; to: string }
}

/** The rules of a page. An edit marks those for a state, such as hovering, to keep them winning. */
const sheets = (html: string) =>
  (html.match(/<style\b[\s\S]*?<\/style>/gi) ?? []).join('\n').replace(/\s*!important/g, '')
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

type Source = NonNullable<ReturnType<typeof writtenSource>>
type Attributes = Readonly<Record<string, string>>

/** An element's own style before and after, or null when another of its attributes changed. */
function styleChange(was: Attributes = {}, is: Attributes = {}) {
  const { style: before = '', ...rest } = was
  const { style: after = '', ...others } = is
  return isEqual(rest, others) ? { before, after } : null
}

/** The words of a layer in a `<span>` of their own, which an edit puts around them to style them. */
interface Wrapper {
  id: number
  parent: number
}

/**
 * Finds the spans an edit put around all that an element says: their style is the element's own,
 * as nothing else is in it.
 */
function wrappersIn(was: Source, is: Source): Wrapper[] {
  const known = new Set(was.outline().map(({ id }) => id))
  const now = is.outline()
  return now.flatMap(({ id, parent, kind }) => {
    if (known.has(id) || kind !== 'element' || parent === null || !known.has(parent)) return []
    const { name, attributes = {} } = is.element(id) ?? {}
    const isAlone = now.every((node) => node.parent !== parent || node.id === id)
    const isPlain = name === 'span' && Object.keys(attributes).every((one) => one === 'style')
    return isAlone && isPlain ? [{ id, parent }] : []
  })
}

/** The nodes of a page as they were before the spans were put in. */
function withoutWrappers(source: Source, wrappers: readonly Wrapper[]) {
  const around = new Map(wrappers.map(({ id, parent }) => [id, parent]))
  return source.outline().flatMap(({ id, parent }) => {
    if (around.has(id)) return []
    return [{ id, parent: parent === null ? null : (around.get(parent) ?? parent) }]
  })
}

/**
 * The edits between two versions of a component's code, or null when something else changed than
 * what elements look like and say: layers added, removed or moved, or a rule for a state.
 */
export function editsBetween(before: WrittenHTML, after: WrittenHTML): ElementEdit[] | null {
  const [was, is] = [writtenSource(before), writtenSource(after)]
  if (!was || !is || sheets(before.html) !== sheets(after.html)) return null
  const wrappers = wrappersIn(was, is)
  const nodes = was.outline()
  const places = nodes.map(({ id, parent }) => ({ id, parent }))
  if (!isEqual(places, withoutWrappers(is, wrappers))) return null
  const edits: ElementEdit[] = []
  for (const { id, kind, parent } of nodes) {
    const [one, other] = [was.element(id), is.element(id)]
    if (kind === 'text') {
      const words = { from: oneLine(one?.text ?? ''), to: oneLine(other?.text ?? '') }
      const isShown = parent !== null && was.element(parent)?.name !== 'style'
      if (isShown && words.from !== words.to) edits.push({ element: parent, words })
    } else if (kind !== 'other') {
      const style = styleChange(one?.attributes, other?.attributes)
      if (style === null) return null
      if (style.before !== style.after) edits.push({ element: id, style })
    }
  }
  return [...edits, ...wrappers.map((wrapper) => wrapperEdit(was, is, wrapper))]
}

/** The style of a span put around an element's words, as an edit of the element. */
function wrapperEdit(was: Source, is: Source, { id, parent }: Wrapper): ElementEdit {
  const before = was.element(parent)?.attributes?.style ?? ''
  const added = is.element(id)?.attributes?.style ?? ''
  return { element: parent, shownBy: id, style: { before, after: `${before};${added}` } }
}
