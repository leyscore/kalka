import { isEqual, omit, pick, without } from 'es-toolkit'

import { serializeNode, sceneNodeToDesignDocument } from '@kalka/dom-css/export'
import type { HTMLNode, HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { laidOutByPage, layerCSS, px, styleEdits } from '@kalka/scene-graph/css-model'

import { drawingAround, drawingHolding } from '#core/editor/page-elements/drawings'
import { renderSVGNode } from '#core/io/formats/svg/node'

import { ComponentStates } from './component-states'
import { newElement } from './drawing/outline'
import { inlineStyleOf, styleable } from './element'

/** A layer before an edit, and the one it was in. */
export interface LayerBefore {
  layer: SceneNode
  parent: SceneNode | undefined
}

/** What happened to the layers of an artboard since its code was last written. */
export interface StructureChanges {
  /** Elements whose layers were deleted or went elsewhere. */
  gone: Set<number>
  /** Layers that came in: new ones, copies, and those of other artboards. */
  arrived: Set<string>
  /** Layers that were there and took another place, as they were in the one they left. */
  moved: Map<string, LayerBefore>
  /**
   * CSS to place some of the layers that came in with, instead of where their layers are: the
   * page lays them out like the elements written beside them.
   */
  placed?: ReadonlyMap<string, Readonly<Record<string, string>>>
}

/** Elements the browser gives no margin of its own. */
const BARE_TAGS = new Set(['div', 'span', 'section', 'header', 'footer', 'main', 'nav', 'article'])

/** Elements whose content only shows where others refer to it. */
const DEFINITIONS = new Set(['defs', 'symbol'])

const PLACE = ['position', 'left', 'top', 'right', 'bottom', 'width', 'height']

/** What of a layer's CSS is about the one it is in, except its size. */
const AMONG_OTHERS = [
  ...without(PLACE, 'width', 'height'),
  'margin',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'align-self',
  'justify-self'
]

/** Says whole where and how large a layer is drawn, whatever its page's rules would give it. */
const placeOf = (css: Readonly<Record<string, string>>): Record<string, string> => ({
  ...pick(css, PLACE),
  margin: '0',
  'box-sizing': 'border-box'
})

/** What a new element has to say so that the browser and the page draw it as the layer is. */
function neutral(tag: string, style: Readonly<Record<string, string>>): Record<string, string> {
  // Pages count padding in or out of a size as they please; a layer's holds it.
  const holds = Object.keys(style).some((name) => /^(?:padding|border(?!-radius))/.test(name))
  return {
    ...(holds && { 'box-sizing': 'border-box' }),
    ...(!BARE_TAGS.has(tag) && { margin: '0' })
  }
}

/** Elements by id, with where each stands in the page. */
class Outline {
  private readonly places = new Map<number, HTMLNode & { at: number }>()
  readonly body: number | null

  constructor(readonly nodes: readonly HTMLNode[]) {
    for (const [at, node] of nodes.entries()) this.places.set(node.id, { ...node, at })
    this.body = nodes.find((node) => node.kind === 'body')?.id ?? null
  }

  has(id: number): boolean {
    return this.places.has(id)
  }

  contains(outer: number, id: number): boolean {
    let at = this.places.get(id)?.parent ?? null
    while (at !== null && at !== outer) at = this.places.get(at)?.parent ?? null
    return at !== null
  }

  /** An element's id and those of all in it, in document order. */
  isText(id: number): boolean {
    return this.places.get(id)?.kind === 'text'
  }

  subtree(id: number): number[] {
    return this.nodes
      .filter((node) => node.id === id || this.contains(id, node.id))
      .map((n) => n.id)
  }
}

/** Whether a layer is the same as another, inside too, so its element can be written again. */
function sameLayer(graph: SceneGraph, a: SceneNode, b: SceneNode): boolean {
  return (
    a.type === b.type &&
    a.writtenElement === b.writtenElement &&
    a.text === b.text &&
    isEqual(a.styleRuns, b.styleRuns) &&
    isEqual(a.htmlClasses, b.htmlClasses) &&
    a.childIds.length === b.childIds.length &&
    a.childIds.every((id, at) => {
      const child = graph.getNode(id)
      const other = graph.getNode(b.childIds[at])
      return child !== undefined && other !== undefined && sameLayer(graph, child, other)
    })
  )
}

/** Writes into an artboard's code where its layers are now. */
class StructureWriter {
  /** The elements given to layers that had none of this code, or took a new one. */
  readonly given = new Map<string, number | null>()
  /**
   * The layer each element of the code is, and whether it only is what a `<use>` draws of it: one
   * that also stands in the page by itself goes first.
   */
  private readonly layers = new Map<number, { layer: SceneNode; isCopy: boolean }>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly source: HTMLSource,
    private readonly artboard: SceneNode,
    private readonly changes: StructureChanges,
    private readonly added: Map<string, string | null>
  ) {}

  write(): void {
    this.index(this.artboard)
    const { arrived, moved } = this.changes
    const parents = new Set<string>()
    for (const id of [...arrived, ...moved.keys()]) {
      const parentId = this.graph.getNode(id)?.parentId
      if (parentId && !arrived.has(parentId) && this.holds(parentId)) parents.add(parentId)
    }
    for (const id of parents) {
      const parent = this.graph.getNode(id)
      const element = parent && this.elementOf(parent)
      if (parent && element !== null && element !== undefined) this.writeChildren(parent, element)
    }
    this.writeStates()
    const gone = [...this.changes.gone].filter((element) => !this.isDefinition(element))
    for (const element of gone) if (this.layers.get(element)?.isCopy) this.keepForUses(element)
    for (const element of gone)
      if (!this.layers.has(element)) this.source.edit({ op: 'remove', id: element })
  }

  /** The instances that came in look under the pointer as their components do. */
  private writeStates(): void {
    const states = new ComponentStates(this.graph, this.source, this.artboard)
    for (const id of this.changes.arrived) {
      const layer = this.graph.getNode(id)
      if (layer?.type === 'INSTANCE') states.write(layer, (each) => this.given.get(each.id) ?? null)
    }
  }

  /** Whether an element draws nothing itself: what went is one of the `<use>`s that draw it. */
  private isDefinition(element: number): boolean {
    let at = this.source.element(element)
    while (at?.name && !DEFINITIONS.has(at.name))
      at = at.parent === null ? undefined : this.source.element(at.parent)
    return at?.name !== undefined
  }

  /** Puts a shape that was deleted, and that a `<use>` still draws, where only those draw it. */
  private keepForUses(element: number): void {
    const { source } = this
    const drawing = this.drawingOf(element)
    if (drawing === null) return
    const children = source
      .elements(drawing)
      .filter(({ parent, name }) => parent === drawing && name)
    let defs = children.find(({ name }) => name === 'defs')?.id
    if (defs === undefined) {
      const known = this.outline()
      const before = children.at(0)?.id ?? null
      if (source.edit({ op: 'insert', id: drawing, before, html: '<defs></defs>' })) return
      defs = this.addedTo(known).at(0)?.id
    }
    if (defs !== undefined) source.edit({ op: 'move', id: element, parent: defs, before: null })
  }

  /** The outermost `<svg>` an element is in. */
  private drawingOf(element: number): number | null {
    let drawing: number | null = null
    for (let at = this.source.element(element); at;) {
      if (at.name === 'svg') drawing = at.id
      at = at.parent === null ? undefined : this.source.element(at.parent)
    }
    return drawing
  }

  private outline(): Outline {
    return new Outline(this.source.outline())
  }

  /** The element just written and all in it, without the line break before it. */
  private addedTo(known: Outline): HTMLNode[] {
    const added = this.outline().nodes.filter((node) => !known.has(node.id))
    const first = added.findIndex((node) => node.kind !== 'other' && node.kind !== 'text')
    return first === -1 ? [] : added.slice(first)
  }

  private holds(id: string): boolean {
    let node = this.graph.getNode(id)
    while (node && node.id !== this.artboard.id)
      node = node.parentId ? this.graph.getNode(node.parentId) : undefined
    return node !== undefined
  }

  private index(node: SceneNode, isCopy = false): void {
    const { writtenElement: element, id, type } = node
    if (this.changes.arrived.has(id)) return
    if (element !== null && !(isCopy && this.layers.has(element)))
      this.layers.set(element, { layer: node, isCopy })
    const isUse =
      type === 'GROUP' && element !== null && this.source.element(element)?.name === 'use'
    for (const child of this.graph.getChildren(id)) this.index(child, isCopy || isUse)
  }

  private elementOf(node: SceneNode): number | null {
    if (node.id === this.artboard.id && node.writtenElement === null) return this.outline().body
    if (this.given.has(node.id)) return this.given.get(node.id) ?? null
    return this.changes.arrived.has(node.id) ? null : node.writtenElement
  }

  /** Puts the layers that came or moved into `parent` in its element, among those there. */
  private writeChildren(parent: SceneNode, element: number): void {
    const inDrawing = drawingHolding(this.graph, parent.id) !== null
    if (!inDrawing) this.keepPlaces(parent, element)
    let before: number | null = null
    let pins = false
    for (const child of this.graph.getChildren(parent.id).toReversed()) {
      let own = this.elementOf(child)
      const was = this.changes.moved.get(child.id)
      const isNew = this.changes.arrived.has(child.id)
      if (isNew) own = this.writeArrival(child, element, before)
      else if (inDrawing && own !== null && was)
        this.source.edit({ op: 'move', id: own, parent: element, before })
      else if (own !== null && was) own = this.writeMove(child, own, parent, element, before, was)
      if ((isNew && !this.changes.placed?.has(child.id)) || was)
        pins ||= layerCSS(child, parent).position === 'absolute'
      // A text beside elements has none of its own.
      if (own !== null) before = own
    }
    if (pins && !inDrawing) this.holdPlaces(parent, element)
  }

  /**
   * Makes an element the one that layers in it are placed from. One that was there may say
   * nothing of it, where one written here does (`insert`).
   */
  private holdPlaces(layer: SceneNode, element: number): void {
    if (this.changes.arrived.has(layer.id) || layer.writtenElement === null) return
    if (layer.layoutPositioning === 'ABSOLUTE' || layer.style.position) return
    // A layer among free ones counts as placed, while its page may well lay it out.
    if (/(?:^|;)\s*position\s*:/i.test(inlineStyleOf(this.source, element))) return
    this.source.edit({ op: 'style', id: element, name: 'position', value: 'relative' })
  }

  /** Moves an element, and styles it for how its new parent places and sizes what is in it. */
  private writeMove(
    layer: SceneNode,
    own: number,
    parent: SceneNode,
    into: number,
    before: number | null,
    was: LayerBefore
  ): number {
    this.source.edit({ op: 'move', id: own, parent: into, before })
    const to = layerCSS(layer, parent)
    // The code may lay out the parent it leaves in ways its layer cannot tell, so where and how
    // large the element was drawn is said whole.
    const placed = to.position === 'absolute' && was.parent?.id !== parent.id
    const styles = Object.entries({
      ...styleEdits(was.layer, layer, parent, was.parent),
      ...(placed && placeOf(to))
    })
    return styles.length === 0 ? own : this.style(layer, own, styles)
  }

  /** Styles the element of a layer, and returns it: one put around it when it is a text. */
  private style(
    layer: SceneNode,
    own: number,
    styles: ReadonlyArray<readonly [string, string]>
  ): number {
    const element = styleable(this.source, own)
    if (element !== own) this.given.set(layer.id, element)
    for (const [name, value] of styles) this.source.edit({ op: 'style', id: element, name, value })
    return element
  }

  /** Whether the page lays out the element a layer had in `parent`. */
  private isLaidOut(layer: SceneNode, parent: SceneNode, element: number): boolean {
    return laidOutByPage(layer, parent, inlineStyleOf(this.source, element))
  }

  /**
   * Layers its page lays out keep their places when some of them are put in a group, which takes
   * those out of the page's layout: the others would fill the room they leave.
   */
  private keepPlaces(parent: SceneNode, element: number): void {
    const children = this.graph.getChildren(parent.id)
    const grouped = children
      .filter((child) => this.changes.arrived.has(child.id))
      .flatMap((group) => this.graph.getChildren(group.id))
      .some((layer) => {
        const was = this.changes.moved.get(layer.id)
        const own = this.elementOf(layer)
        return (
          was?.parent?.id === parent.id &&
          own !== null &&
          this.isLaidOut(was.layer, was.parent, own)
        )
      })
    if (!grouped) return
    for (const child of children) {
      const own = this.elementOf(child)
      if (own === null || !this.isLaidOut(child, parent, own)) continue
      this.style(child, own, Object.entries(placeOf(layerCSS(child, parent))))
    }
    // With nothing left to lay out, only its own size keeps the room it takes.
    const size = {
      ...(element !== this.outline().body && { width: px(parent.width) }),
      height: px(parent.height),
      'box-sizing': 'border-box'
    }
    for (const [name, value] of Object.entries(size))
      this.source.edit({ op: 'style', id: element, name, value })
  }

  private writeArrival(layer: SceneNode, element: number, before: number | null): number | null {
    const original =
      layer.writtenElement === null ? undefined : this.layers.get(layer.writtenElement)?.layer
    const drawing = drawingAround(this.graph, layer)
    const inSame = original && drawingAround(this.graph, original)?.id === drawing?.id
    if (original && inSame && sameLayer(this.graph, layer, original)) {
      const copy = this.copy(original, layer, element, before)
      if (copy !== null) return copy
    }
    const id = drawing ? this.draw(layer, element, before) : this.insert(layer, element, before)
    this.given.set(layer.id, id)
    // What is in a text or a drawing is written with it.
    if (id !== null && layer.type !== 'TEXT') this.writeChildren(layer, id)
    return id
  }

  /** Writes the element of `original` once more, for `layer`, with what differs between them. */
  private copy(
    original: SceneNode,
    layer: SceneNode,
    parent: number,
    before: number | null
  ): number | null {
    const from = original.writtenElement
    if (from === null) return null
    const known = this.outline()
    // A copy of a text beside elements would run into it, so it is written in one of its own.
    if (known.isText(from)) return null
    if (this.source.edit({ op: 'copy', id: from, parent, before })) return null
    const written = this.addedTo(known)
    const copies = new Map(known.subtree(from).map((id, at) => [id, written.at(at)?.id ?? null]))
    this.adopt(original, layer, copies)
    return copies.get(from) ?? null
  }

  private adopt(
    original: SceneNode,
    layer: SceneNode,
    copies: ReadonlyMap<number, number | null>
  ): void {
    const { graph } = this
    const own = layer.writtenElement
    // What a `<use>` draws is written elsewhere, and once for all of them.
    const element = own !== null && copies.has(own) ? (copies.get(own) ?? null) : own
    this.given.set(layer.id, element)
    const isDrawn = drawingAround(graph, layer) !== null
    if (isDrawn) this.added.set(layer.id, original.id)
    if (element !== null && !isDrawn) {
      const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
      const oldParent = original.parentId ? graph.getNode(original.parentId) : undefined
      for (const [name, value] of Object.entries(styleEdits(original, layer, parent, oldParent)))
        this.source.edit({ op: 'style', id: element, name, value })
    }
    for (const [at, id] of layer.childIds.entries()) {
      const child = graph.getNode(id)
      const same = graph.getNode(original.childIds[at])
      if (child && same) this.adopt(same, child, copies)
    }
  }

  /** Writes the element of a new layer in an SVG, whose place and paint are written after. */
  private draw(layer: SceneNode, parent: number, before: number | null): number | null {
    const known = this.outline()
    // Nothing can be put in an element that closes itself.
    const html = renderSVGNode(newElement(layer)).replace(/^<g\/>$/, '<g></g>')
    if (this.source.edit({ op: 'insert', id: parent, before, html })) return null
    this.added.set(layer.id, null)
    return this.addedTo(known).at(0)?.id ?? null
  }

  /** Writes a layer that has no code yet, without the layers in it. */
  private insert(layer: SceneNode, parent: number, before: number | null): number | null {
    const node = sceneNodeToDesignDocument(this.graph, layer.id, {
      includeSourceIds: false,
      shallow: true
    }).children.at(0)
    if (node?.type !== 'element') return null
    const known = this.outline()
    const placed = this.changes.placed?.get(layer.id)
    const drawn = placed ? omit(node.inlineStyle ?? {}, AMONG_OTHERS) : (node.inlineStyle ?? {})
    const element = {
      ...node,
      inlineStyle: { ...neutral(node.tagName, drawn), ...drawn, ...placed }
    }
    const html = (tagName: string) => serializeNode({ ...element, tagName })
    // A box is not allowed among the words of a paragraph, where a `span` drawn as one is.
    const refused =
      this.source.edit({ op: 'insert', id: parent, before, html: html(node.tagName) }) &&
      this.source.edit({ op: 'insert', id: parent, before, html: html('span') })
    if (refused) return null
    return this.addedTo(known).at(0)?.id ?? null
  }
}

/**
 * Writes into the code of an artboard the layers that came, went and moved. Returns the element
 * each layer now stands for, for those where that changed, and notes in `added` those that came
 * into an SVG, with the layer each is a copy of.
 */
export function writeStructure(
  graph: SceneGraph,
  source: HTMLSource,
  artboard: SceneNode,
  changes: StructureChanges,
  added: Map<string, string | null>
): ReadonlyMap<string, number | null> {
  const writer = new StructureWriter(graph, source, artboard, changes, added)
  writer.write()
  return writer.given
}
