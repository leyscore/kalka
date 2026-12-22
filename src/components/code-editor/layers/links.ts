import {
  Facet,
  StateEffect,
  StateField,
  type ChangeDesc,
  type EditorState,
  type Extension
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { groupBy } from 'es-toolkit/array'

import type { DesignJSXElement } from '@kalka/design-jsx'

import type { CodeLayer, LayerLinkSource } from '@/app/code/layers/links'

import { movedBlocks, moveOf } from './moves'
import type { StaleCode } from './stale'
import { documentTree, openingTagOf, tagNameOf, textOf, type TextRange } from './syntax'

/** A JSX element in the document and the layers it produced. */
export interface LinkedElement extends TextRange {
  /** Where the opening tag ends: an issue with an attribute is underlined before it. */
  openTo: number
  name: TextRange
  /** The closing tag's name; a self-closing element has none. */
  closingName: TextRange | null
  /** At least one; a component used twice has a layer for each use. */
  layerIds: readonly string[]
  /**
   * The first layer as Design JSX wrote it when the code last matched it. Where the layer's
   * description differs from it since, the canvas has changed and the code is to be patched.
   */
  base: DesignJSXElement | null
}

export interface LayerLinkConfig {
  /** Runtime type of a tag name, to tell elements on the same line apart. */
  typeOf?: (tagName: string) => string | undefined
  /** The layers of the element around the cursor while the editor has focus, else `null`. */
  onActive: (layerIds: readonly string[] | null) => void
  /** The layer as Design JSX writes it now, or `null` when it cannot be patched. */
  describe?: (layerId: string) => DesignJSXElement | null
  /** Explains code the canvas has changed since but could not patch. */
  staleMessage?: (stale: StaleCode) => string
}

export const layerLinkConfig = Facet.define<LayerLinkConfig, LayerLinkConfig | null>({
  combine: (configs) => configs.at(-1) ?? null
})

/** Links the document anew. */
export const setLayerLinks = StateEffect.define<LayerLinkSource | null>()
export const relinks = (effect: StateEffect<unknown>) => effect.is(setLayerLinks)

/** The code now matches these layers as described: the new base of each. */
export const setLayerBases = StateEffect.define<ReadonlyMap<string, DesignJSXElement>>()

/** Links the elements written into a range of the new document to layers, in element order. */
export const linkWritten = StateEffect.define<TextRange & { layerIds: readonly string[] }>()

type WrittenElement = Omit<LinkedElement, 'layerIds' | 'base'>

/** The JSX elements inside a range in pre-order, the order in which exporters write layers. */
function elementsWithin(state: EditorState, { from, to }: TextRange): WrittenElement[] {
  const elements: WrittenElement[] = []
  documentTree(state).iterate({
    from,
    to,
    enter({ name: kind, from: start, to: end, node }) {
      if (kind !== 'JSXElement' || start < from || end > to) return
      const tag = openingTagOf(node)
      const name = tagNameOf(tag)
      if (!tag || !name) return
      const closing = tagNameOf(node.getChild('JSXCloseTag'))
      elements.push({
        from: start,
        to: end,
        openTo: tag.to,
        name: { from: name.from, to: name.to },
        closingName: closing && { from: closing.from, to: closing.to }
      })
    }
  })
  return elements
}

/** Gives elements their layers, with each first layer as it is now for its base. */
function link(
  state: EditorState,
  elements: WrittenElement[],
  layersOf: (element: WrittenElement, index: number) => readonly string[]
): LinkedElement[] {
  const describe = state.facet(layerLinkConfig)?.describe
  return elements.flatMap((element, index) => {
    const layerIds = layersOf(element, index)
    if (layerIds.length === 0) return []
    return { ...element, layerIds, base: describe?.(layerIds[0]) ?? null }
  })
}

/** The nth element made the nth layer. */
function linkInOrder(
  state: EditorState,
  range: TextRange,
  layerIds: ReadonlyArray<string | null>
): LinkedElement[] {
  return link(state, elementsWithin(state, range), (_, index) => {
    const id = layerIds[index]
    return id ? [id] : []
  })
}

/** A layer came from the element of its type on its line, or else from the first one there. */
function linkByLine(
  state: EditorState,
  range: TextRange,
  layers: readonly CodeLayer[]
): LinkedElement[] {
  const typeOf = state.facet(layerLinkConfig)?.typeOf
  const elements = elementsWithin(state, range)
  const byLine = groupBy(elements, ({ from }) => state.doc.lineAt(from).number)
  const owned = new Map<WrittenElement, string[]>()
  for (const { line, type, nodeId } of layers) {
    const candidates = Object.hasOwn(byLine, line) ? byLine[line] : []
    const owner =
      candidates.find(({ name }) => typeOf?.(textOf(state, name)) === type) ?? candidates.at(0)
    if (owner) owned.set(owner, [...(owned.get(owner) ?? []), nodeId])
  }
  return link(state, elements, (element) => owned.get(element) ?? [])
}

function linkDocument(state: EditorState, source: LayerLinkSource | null): LinkedElement[] {
  const all = { from: 0, to: state.doc.length }
  if (!source) return []
  return source.kind === 'order'
    ? linkInOrder(state, all, source.layerIds)
    : linkByLine(state, all, source.layers)
}

/** A range after an edit; what is typed at its edges stays outside it. */
function mapRange({ from, to }: TextRange, changes: ChangeDesc): TextRange {
  return { from: changes.mapPos(from, 1), to: changes.mapPos(to, -1) }
}

function mapElement(element: LinkedElement, changes: ChangeDesc): LinkedElement | null {
  const range = mapRange(element, changes)
  if (range.to <= range.from) return null
  return {
    ...element,
    ...range,
    openTo: changes.mapPos(element.openTo, -1),
    name: mapRange(element.name, changes),
    closingName: element.closingName && mapRange(element.closingName, changes)
  }
}

/** An element inside a block of text that moved, as it was in its new place. */
function shiftElement(element: LinkedElement, by: number): LinkedElement {
  const shift = ({ from, to }: TextRange) => ({ from: from + by, to: to + by })
  return {
    ...element,
    ...shift(element),
    openTo: element.openTo + by,
    name: shift(element.name),
    closingName: element.closingName && shift(element.closingName)
  }
}

/** Linked elements, kept in place through edits until the next source replaces them. */
export const linkedElements = StateField.define<LinkedElement[]>({
  create: () => [],
  update(current, { state, changes, docChanged, effects }) {
    for (const effect of effects) {
      if (effect.is(setLayerLinks)) return linkDocument(state, effect.value)
    }
    let elements = current
    if (docChanged) {
      const moved = movedBlocks(effects)
      elements = elements.flatMap((element) => {
        const by = moveOf(moved, element)
        return (by === null ? mapElement(element, changes) : shiftElement(element, by)) ?? []
      })
      if (moved.length > 0) elements.sort((a, b) => a.from - b.from)
    }
    for (const effect of effects) {
      if (effect.is(setLayerBases)) {
        elements = elements.map((element) => {
          const base = effect.value.get(element.layerIds[0])
          return base ? { ...element, base } : element
        })
      } else if (effect.is(linkWritten)) {
        const written = linkInOrder(state, effect.value, effect.value.layerIds)
        elements = [...elements, ...written].sort((a, b) => a.from - b.from)
      }
    }
    return elements
  }
})

/** The innermost linked element around a position. */
function linkedElementAt(state: EditorState, pos: number): LinkedElement | null {
  let innermost: LinkedElement | null = null
  for (const element of state.field(linkedElements)) {
    if (pos < element.from || element.to <= pos) continue
    const size = element.to - element.from
    if (!innermost || size < innermost.to - innermost.from) innermost = element
  }
  return innermost
}

const tagMark = Decoration.mark({ class: 'cm-layer-tag' })
const tagTheme = EditorView.baseTheme({
  '.cm-layer-tag': { backgroundColor: 'rgb(59 130 246 / 0.22)', borderRadius: '2px' }
})

/** Marks the names of an element's tags, as an editor marks matching tags. */
function markTags(element: LinkedElement | null): DecorationSet {
  if (!element) return Decoration.none
  const { name, closingName } = element
  const names = closingName && closingName.from < closingName.to ? [name, closingName] : [name]
  return Decoration.set(names.map(({ from, to }) => tagMark.range(from, to)))
}

/** The element the cursor is in is the active one, while the editor has focus. */
class ActiveElement {
  decorations = Decoration.none
  /** What was last reported: where the element starts and its layers. */
  private active: { from: number; layers: string } | null = null

  constructor(private readonly view: EditorView) {
    this.follow()
  }

  update({ docChanged, selectionSet, focusChanged, transactions }: ViewUpdate) {
    const relinked = transactions.some(({ effects }) => effects.some(relinks))
    if (docChanged || selectionSet || focusChanged || relinked) this.follow()
  }

  destroy() {
    if (this.active) this.report(null)
  }

  private follow() {
    const { state, hasFocus } = this.view
    const element = hasFocus ? linkedElementAt(state, state.selection.main.head) : null
    this.decorations = markTags(element)
    const active = element && { from: element.from, layers: element.layerIds.join(',') }
    const same = active?.from === this.active?.from && active?.layers === this.active?.layers
    this.active = active
    if (!same) this.report(element?.layerIds ?? null)
  }

  private report(layerIds: readonly string[] | null) {
    this.view.state.facet(layerLinkConfig)?.onActive(layerIds)
  }
}

/** Links JSX elements to canvas layers: the element around the cursor marks its layer. */
export function layerLinks(config: LayerLinkConfig): Extension {
  return [
    layerLinkConfig.of(config),
    linkedElements,
    ViewPlugin.fromClass(ActiveElement, { decorations: ({ decorations }) => decorations }),
    tagTheme
  ]
}
