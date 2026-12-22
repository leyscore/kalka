import type { EditorState } from '@codemirror/state'

import type { LayerSync } from '@/app/code/layers/links'

import type { ElementChange, PatchDraft, TextLinks } from './draft'
import type { LinkedElement } from './links'
import { indentAt, reindent, textOf, wholeLines, type TextRange } from './syntax'

type LayerSnippet = LayerSync['snippet']

/** An element whose child layers changed, and what the code holds of them. */
interface Parent extends ElementChange {
  /** The elements written inside it, by layer. */
  written: ReadonlyMap<string, LinkedElement>
}

/** The code of layers the canvas added, one under another, as elements to link. */
function newLayers(layerIds: readonly string[], indent: string, snippet: LayerSnippet) {
  const links: TextLinks[] = []
  let text = ''
  for (const layerId of layerIds) {
    const added = snippet(layerId)
    if (!added) continue
    if (text) text += `\n${indent}`
    const code = reindent(added.code, indent)
    links.push({ offset: text.length, length: code.length, layerIds: added.layerIds })
    text += code
  }
  return { text, links }
}

const shift = (links: TextLinks[], by: number) =>
  links.map((link) => ({ ...link, offset: link.offset + by }))

/** Writes new layers under the sibling before them, or else above the one after them. */
function writeBeside(
  draft: PatchDraft,
  sibling: LinkedElement,
  side: 'after' | 'before',
  layerIds: readonly string[],
  snippet: LayerSnippet
) {
  const indent = indentAt(draft.state, sibling.from)
  const { text, links } = newLayers(layerIds, indent, snippet)
  if (!text) return
  const lineBreak = `\n${indent}`
  if (side === 'before') {
    draft.replace({ from: sibling.from, to: sibling.from }, text + lineBreak, { links })
    return
  }
  draft.replace({ from: sibling.to, to: sibling.to }, lineBreak + text, {
    links: shift(links, lineBreak.length)
  })
}

/** Writes new layers into an element that has none in the code yet. */
function writeInside(
  draft: PatchDraft,
  { node, element }: Parent,
  layerIds: readonly string[],
  snippet: LayerSnippet
) {
  const { state } = draft
  const outer = indentAt(state, element.from)
  const lineBreak = `\n${outer}  `
  const { text, links } = newLayers(layerIds, `${outer}  `, snippet)
  if (!text) return
  const open = node.getChild('JSXOpenTag')
  if (open) {
    draft.replace({ from: open.to, to: open.to }, lineBreak + text, {
      links: shift(links, lineBreak.length)
    })
    return
  }
  // A self-closing element opens up to hold its first children.
  const tag = node.getChild('JSXSelfClosingTag')
  const end = tag?.lastChild
  if (!tag || !end) return
  const head = textOf(state, { from: tag.from, to: end.from }).trimEnd()
  draft.replace(
    { from: tag.from + head.length, to: end.to },
    `>${lineBreak}${text}\n${outer}</${textOf(state, element.name)}>`,
    { links: shift(links, lineBreak.length + 1) }
  )
}

/** Writes the layers the canvas added, each run of them beside the nearest child in the code. */
function addChildren(
  draft: PatchDraft,
  parent: Parent,
  known: ReadonlySet<string>,
  order: readonly string[],
  snippet: LayerSnippet
) {
  const { written } = parent
  /** New layers since the last child in the code, which is `previous`. */
  let run: string[] = []
  let previous: LinkedElement | undefined
  for (const layerId of order) {
    const child = written.get(layerId)
    if (!known.has(layerId)) run.push(layerId)
    else if (child) {
      if (run.length > 0) {
        if (previous) writeBeside(draft, previous, 'after', run, snippet)
        else writeBeside(draft, child, 'before', run, snippet)
      }
      run = []
      previous = child
    }
  }
  if (run.length === 0) return
  if (previous) writeBeside(draft, previous, 'after', run, snippet)
  else writeInside(draft, parent, run, snippet)
}

/** A blank line or a JSX comment, the only code that may sit between children that move. */
const TRIVIA_LINE = /^\s*(?:\{\s*\/\*.*\*\/\s*\}\s*)?$/
const isTrivia = (text: string) => text.split('\n').every((line) => TRIVIA_LINE.test(line))

/**
 * Cuts the children, which follow one another from a line's start, into blocks: each with the
 * blank lines and comments above it, which move with it as written. Nothing when a child shares a
 * line with other code, or when more than comments sits between two of them.
 */
function blocksOf(
  state: EditorState,
  start: number,
  children: ReadonlyMap<string, LinkedElement>
): Map<string, TextRange> | null {
  const { doc } = state
  const blocks = new Map<string, TextRange>()
  let from = start
  for (const [layerId, child] of children) {
    const first = doc.lineAt(child.from)
    const last = doc.lineAt(child.to)
    if (first.from < from) return null
    const beside = doc.sliceString(first.from, child.from) + doc.sliceString(child.to, last.to)
    if (beside.trim() || !isTrivia(doc.sliceString(from, first.from))) return null
    blocks.set(layerId, { from, to: last.to })
    from = last.to + 1
  }
  return blocks
}

/**
 * Writes the children again in the canvas's order: those in the code move as they are written,
 * with the comments above them, added layers are generated and deleted ones left out. False when
 * they cannot move safely.
 */
function reorderChildren(
  draft: PatchDraft,
  { node, written, base, next }: Parent,
  snippet: LayerSnippet
): boolean {
  const { state } = draft
  const children = new Map(
    base.childIds.flatMap((id) => {
      const child = written.get(id)
      return child ? [[id, child] as const] : []
    })
  )
  const [first] = children.values()
  const open = node.getChild('JSXOpenTag')
  if (!open) return false
  const openLine = state.doc.lineAt(open.to)
  if (state.doc.sliceString(open.to, openLine.to).trim()) return false
  const from = openLine.to + 1
  const blocks = blocksOf(state, from, children)
  if (!blocks) return false

  const indent = indentAt(state, first.from)
  const span = { from, to: Math.max(...Array.from(blocks.values(), (block) => block.to)) }
  const links: TextLinks[] = []
  const kept: Array<TextRange & { offset: number }> = []
  const lines: string[] = []
  let offset = 0
  function append(text: string) {
    lines.push(text)
    offset += text.length + 1
  }
  for (const layerId of next.childIds) {
    const block = blocks.get(layerId)
    if (block) {
      kept.push({ ...block, offset })
      append(textOf(state, block))
      continue
    }
    const added = snippet(layerId)
    if (!added) continue
    const code = reindent(added.code, indent)
    links.push({ offset: offset + indent.length, length: code.length, layerIds: added.layerIds })
    append(indent + code)
  }
  draft.replace(span, lines.join('\n'), { links, kept })
  draft.settle(span)
  return true
}

/** The first element written for each layer inside another element, all the way down. */
function writtenWithin(outer: LinkedElement, elements: readonly LinkedElement[]) {
  const inside = elements.filter(
    (element) => element !== outer && outer.from <= element.from && element.to <= outer.to
  )
  // Later entries win in a map, and a layer's first element is the one to patch.
  return new Map(inside.toReversed().map((element) => [element.layerIds[0], element]))
}

/** Brings the layers added to, deleted from and moved within an element into its code. */
export function patchChildren(
  draft: PatchDraft,
  change: ElementChange,
  elements: readonly LinkedElement[],
  snippet: LayerSnippet
) {
  const { element, base, next } = change
  const written = writtenWithin(element, elements)
  const parent: Parent = { ...change, written }
  const before = new Set(base.childIds)
  const after = new Set(next.childIds)
  const stayed = (id: string) => before.has(id) && after.has(id) && written.has(id)
  const order = next.childIds.filter(stayed)
  if (base.childIds.filter(stayed).some((id, at) => id !== order[at])) {
    // A reorder writes the additions and leaves out the deletions too.
    if (reorderChildren(draft, parent, snippet)) return
    // Children that cannot move stay where they are, and the parent says so.
    draft.leave({ kind: 'order', ...element.name })
  }
  for (const layerId of base.childIds) {
    const child = written.get(layerId)
    if (!child || after.has(layerId)) continue
    draft.replace(wholeLines(draft.state, child))
    draft.settle(child)
  }
  addChildren(draft, parent, before, next.childIds, snippet)
}
