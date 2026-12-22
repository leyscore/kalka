import { isEqual, pick } from 'es-toolkit'

import { serializeNode, sceneNodeToDesignDocument } from '@kalka/dom-css/export'
import type { HTMLNode, HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { layerCSS, styleEdits } from '@kalka/scene-graph/css-model'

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
}

/** The element to style for `id`: itself, or one put around it when it is a text. */
export function styleable(source: HTMLSource, id: number): number {
  const known = new Map(source.outline().map((node) => [node.id, node.kind]))
  if (known.get(id) !== 'text' || source.edit({ op: 'wrap', id })) return id
  return source.outline().find((node) => !known.has(node.id) && node.kind === 'element')?.id ?? id
}

/** Elements the browser gives no margin of its own. */
const BARE_TAGS = new Set(['div', 'span', 'section', 'header', 'footer', 'main', 'nav', 'article'])

const PLACE = ['position', 'left', 'top', 'right', 'bottom', 'width', 'height']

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
  /** The layer each element of the code is. */
  private readonly layers = new Map<number, SceneNode>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly source: HTMLSource,
    private readonly artboard: SceneNode,
    private readonly changes: StructureChanges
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
    for (const element of this.changes.gone)
      if (!this.layers.has(element)) this.source.edit({ op: 'remove', id: element })
  }

  private outline(): Outline {
    return new Outline(this.source.outline())
  }

  /** The element just written and all in it, without the line break before it. */
  private added(known: Outline): HTMLNode[] {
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

  private index(node: SceneNode): void {
    if (this.changes.arrived.has(node.id)) return
    if (node.writtenElement !== null) this.layers.set(node.writtenElement, node)
    for (const child of this.graph.getChildren(node.id)) this.index(child)
  }

  private elementOf(node: SceneNode): number | null {
    if (node.id === this.artboard.id && node.writtenElement === null) return this.outline().body
    if (this.given.has(node.id)) return this.given.get(node.id) ?? null
    return this.changes.arrived.has(node.id) ? null : node.writtenElement
  }

  /** Puts the layers that came or moved into `parent` in its element, among those there. */
  private writeChildren(parent: SceneNode, element: number): void {
    let before: number | null = null
    let pins = false
    for (const child of this.graph.getChildren(parent.id).toReversed()) {
      let own = this.elementOf(child)
      const was = this.changes.moved.get(child.id)
      const isNew = this.changes.arrived.has(child.id)
      if (isNew) own = this.writeArrival(child, element, before)
      else if (own !== null && was) own = this.writeMove(child, own, parent, element, before, was)
      if (isNew || was) pins ||= layerCSS(child, parent).position === 'absolute'
      // A text beside elements has none of its own.
      if (own !== null) before = own
    }
    if (pins) this.holdPlaces(parent, element)
  }

  /**
   * Makes an element the one that layers in it are placed from. One that was there may say
   * nothing of it, where one written here does (`insert`).
   */
  private holdPlaces(layer: SceneNode, element: number): void {
    if (this.changes.arrived.has(layer.id) || layer.writtenElement === null) return
    if (layer.layoutPositioning === 'ABSOLUTE' || layer.style.position) return
    // A layer among free ones counts as placed, while its page may well lay it out.
    const [tag = ''] = this.source.marked(element, 'data-element').split('>', 1)
    if (/\sstyle\s*=[^>]*\bposition\s*:/i.test(tag)) return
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
      ...(placed && { ...pick(to, PLACE), 'box-sizing': 'border-box' })
    })
    if (styles.length === 0) return own
    const element = styleable(this.source, own)
    if (element !== own) this.given.set(layer.id, element)
    for (const [name, value] of styles) this.source.edit({ op: 'style', id: element, name, value })
    return element
  }

  private writeArrival(layer: SceneNode, element: number, before: number | null): number | null {
    const original =
      layer.writtenElement === null ? undefined : this.layers.get(layer.writtenElement)
    if (original && sameLayer(this.graph, layer, original)) {
      const copy = this.copy(original, layer, element, before)
      if (copy !== null) return copy
    }
    const id = this.insert(layer, element, before)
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
    const written = this.added(known)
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
    const element =
      layer.writtenElement === null ? null : (copies.get(layer.writtenElement) ?? null)
    this.given.set(layer.id, element)
    if (element !== null) {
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

  /** Writes a layer that has no code yet, without the layers in it. */
  private insert(layer: SceneNode, parent: number, before: number | null): number | null {
    const node = sceneNodeToDesignDocument(this.graph, layer.id, {
      includeSourceIds: false,
      shallow: true
    }).children.at(0)
    if (node?.type !== 'element') return null
    const known = this.outline()
    const element = {
      ...node,
      inlineStyle: { ...neutral(node.tagName, node.inlineStyle ?? {}), ...node.inlineStyle }
    }
    const html = (tagName: string) => serializeNode({ ...element, tagName })
    // A box is not allowed among the words of a paragraph, where a `span` drawn as one is.
    const refused =
      this.source.edit({ op: 'insert', id: parent, before, html: html(node.tagName) }) &&
      this.source.edit({ op: 'insert', id: parent, before, html: html('span') })
    if (refused) return null
    return this.added(known).at(0)?.id ?? null
  }
}

/**
 * Writes into the code of an artboard the layers that came, went and moved. Returns the element
 * each layer now stands for, for those where that changed.
 */
export function writeStructure(
  graph: SceneGraph,
  source: HTMLSource,
  artboard: SceneNode,
  changes: StructureChanges
): ReadonlyMap<string, number | null> {
  const writer = new StructureWriter(graph, source, artboard, changes)
  writer.write()
  return writer.given
}
