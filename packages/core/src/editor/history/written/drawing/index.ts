import { isEqual, isEqualWith, omit, pick } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'
import {
  scaleNodeChanges,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { BLACK } from '#core/constants'
import { roomAround } from '#core/editor/history/written/element'

import { DrawingCode } from './code'
import { isRedrawn, outlineData } from './outline'
import { writePaint, type DrawingTarget } from './paint'
import { isSamePlace, writePlace } from './place'
import { PageReferences } from './servers'
import { anchorOf } from './text'
import { writeSVGWords } from './words'

/** The layers of an SVG as its code still has them, taken before an edit of any of them. */
export interface DrawingBefore {
  written: WrittenHTML
  layers: ReadonlyMap<string, SceneNode>
}

/** Layers written since: each copy with the id of what it was copied from, null for a new one. */
export type AddedLayers = ReadonlyMap<string, string | null>

type Layers = Pick<SceneGraph, 'getNode'>

/** The elements of the `<use>`s that draw a layer of the SVG `root`, outermost first. */
function usesAround(graph: Layers, root: string, node: SceneNode, code: DrawingCode): number[] {
  const uses: number[] = []
  let layer = graph.getNode(node.parentId ?? '')
  for (; layer && layer.id !== root; layer = graph.getNode(layer.parentId ?? ''))
    if (layer.writtenElement !== null && code.tag(layer.writtenElement) === 'use')
      uses.unshift(layer.writtenElement)
  return uses
}

/** Notes the layers of the SVG `root` as `coded` says its code has them. */
export function drawingBefore(
  graph: SceneGraph,
  root: SceneNode,
  written: WrittenHTML,
  coded: (node: SceneNode) => SceneNode
): DrawingBefore {
  const layers = new Map<string, SceneNode>([[root.id, coded(root)]])
  for (const { node } of graph.flattenTree(root.id)) layers.set(node.id, coded(node))
  return { written, layers }
}

/** Fields no code of an SVG says: which variable a value comes from, and what a file held. */
const UNWRITTEN = ['boundVariables', 'source'] as const

/**
 * Whether an SVG still is as its code has it, as when only a variable was bound to one of its
 * colors: finding nothing to write takes two readings of the whole page.
 */
export function isAsWritten(
  graph: SceneGraph,
  root: SceneNode,
  { layers }: DrawingBefore,
  added: AddedLayers
): boolean {
  const now = [root, ...graph.flattenTree(root.id).map(({ node }) => node)]
  return (
    now.length === layers.size &&
    now.every((node) => {
      const was = layers.get(node.id)
      return was && !added.has(node.id) && isEqual(omit(was, UNWRITTEN), omit(node, UNWRITTEN))
    })
  )
}

/**
 * Where a layer is drawn in the SVG `root`: from a square of one unit onto it. A text is as large
 * as its words make it, so it is told by the point it is placed by.
 */
function placeIn(root: string, node: SceneNode, layers: Layers): Mat3 {
  const inside: Layers = {
    getNode: (id) => (id === root ? undefined : layers.getNode(id))
  }
  const world = getWorldMatrix(node, inside)
  if (node.type === 'TEXT') {
    const { x, y } = anchorOf(node)
    return Matrix.multiply(world, Matrix.translated(x, y))
  }
  return Matrix.multiply(world, Matrix.scaled(node.width || 1, node.height || 1))
}

/** What a layer was, and where its code still puts it, before an edit. */
interface Origin {
  layer: SceneNode
  /** Where the layer was drawn, as {@link placeIn} says it. */
  place: Mat3
  /** Where the coordinates its element is written in landed. */
  written: Mat3
}

/** How an SVG draws an element that says nothing of its paint. */
const unpainted = (node: SceneNode): SceneNode => ({
  ...node,
  // What a group is painted with, its shapes are.
  ...(node.childIds.length === 0 && {
    fills: [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }],
    strokes: []
  }),
  strokeCap: 'NONE',
  strokeJoin: 'MITER',
  opacity: 1,
  visible: true,
  cornerRadius: 0
})

/** Text that says nothing of its type, which any type then differs from. */
const unset = (node: SceneNode): SceneNode => ({
  ...unpainted(node),
  fontSize: 0,
  fontFamily: '',
  fontWeight: 400,
  italic: false,
  letterSpacing: 0,
  textDecoration: 'NONE',
  textAlignHorizontal: 'LEFT',
  styleRuns: []
})

/** The fields of a layer that change with the size it is drawn at. */
const PAINTED = ['strokes', 'cornerRadius', 'fontSize', 'letterSpacing', 'styleRuns'] as const

/** Numbers that only differ by how they were worked out are the same. */
const areNear = (one: unknown, other: unknown) =>
  typeof one === 'number' && typeof other === 'number' ? Math.abs(one - other) < 1e-6 : undefined

/** Writes edits of the layers in one SVG into its code. */
class DrawingWriter {
  private readonly from: DrawingCode
  private readonly target: DrawingTarget
  /** From where the SVG drew something at the size it had to where it does now. */
  private readonly resized: Mat3

  constructor(
    private readonly graph: SceneGraph,
    private readonly root: SceneNode,
    private readonly before: DrawingBefore,
    private readonly added: AddedLayers,
    { source, svg }: { source: HTMLSource; svg: number }
  ) {
    const artboard = writtenArtboard(graph, root)
    const room = artboard ? roomAround(graph, artboard, root) : { width: root.width }
    const code = new DrawingCode(source, svg, root, room)
    const old = writtenSource(before.written)
    this.from = old ? new DrawingCode(old, svg, before.layers.get(root.id) ?? root, room) : code
    const undo = Matrix.invert(this.from.viewport)
    this.resized = undo ? Matrix.multiply(code.viewport, undo) : Matrix.identity()
    this.target = { code, source, graph, references: new PageReferences(source, code.page) }
  }

  write(): void {
    const { from } = this
    const { code } = this.target
    this.places(this.graph.getChildren(this.root.id), Matrix.identity())
    for (const { node } of this.graph.flattenTree(this.root.id)) {
      const origin = this.origin(node)?.layer
      const id = node.writtenElement
      if (!origin || id === null || node.id === this.root.id) continue
      const was = this.added.get(node.id) === null ? origin : this.resizedLayer(origin, node)
      this.measureAt(node)
      if (node.type === 'TEXT') writeSVGWords(this.target, id, was, node)
      if (code.tag(id) === undefined) continue
      const { writtenElement } = origin
      const growth = code.scale / from.scale
      const scale =
        writtenElement === null ? code.scaleIn(id) : from.scaleIn(writtenElement) * growth
      const place = node.type === 'TEXT' ? null : placeIn(this.root.id, node, this.graph)
      writePaint(this.target, id, was, node, { scale, place })
    }
  }

  /** Has the code before and after measure an element where this layer shows it. */
  private measureAt(node: SceneNode): void {
    const uses = usesAround(this.graph, this.root.id, node, this.target.code)
    this.from.drawnThrough(uses)
    this.target.code.drawnThrough(uses)
  }

  /** A layer as it was, had the SVG been as large as it is now: its strokes and type grew with it. */
  private resizedLayer(was: SceneNode, now: SceneNode): SceneNode {
    const growth = this.target.code.scale / this.from.scale
    if (Math.abs(growth - 1) < 1e-6 || !Number.isFinite(growth)) return was
    const grown = { ...was, ...scaleNodeChanges(was, growth, true) }
    const same = PAINTED.filter((field) => isEqualWith(grown[field], now[field], areNear))
    return { ...grown, ...pick(now, same) }
  }

  private origin(node: SceneNode): Origin | null {
    const copied = this.added.get(node.id)
    if (copied === null) {
      const layer = node.type === 'TEXT' ? unset(node) : unpainted(node)
      const place =
        node.type === 'TEXT'
          ? Matrix.translated(0, node.fontSize)
          : Matrix.scaled(node.width || 1, node.height || 1)
      return { layer, place, written: Matrix.identity() }
    }
    const layer = this.before.layers.get(copied ?? node.id)
    if (!layer || layer.writtenElement === null) return null
    const { from } = this
    const id = layer.writtenElement
    return {
      layer,
      place: Matrix.multiply(
        this.resized,
        placeIn(this.root.id, layer, { getNode: (other) => this.before.layers.get(other) })
      ),
      written: Matrix.multiply(this.resized, from.around(id), from.ownMatrix(id))
    }
  }

  /** How an edit moved what is drawn: one matrix for a layer and all in it, null for several. */
  private moved(node: SceneNode): Mat3 | null {
    const children = this.graph.getChildren(node.id)
    if (children.length > 0) {
      const moves = children.map((child) => this.moved(child))
      const [first] = moves
      return first && moves.every((move) => move && isSamePlace(move, first)) ? first : null
    }
    const origin = this.origin(node)
    const undo = origin && Matrix.invert(origin.place)
    if (!undo) return Matrix.identity()
    return Matrix.multiply(placeIn(this.root.id, node, this.graph), undo)
  }

  /** Writes where layers are, in elements that `around` has moved already. */
  private places(layers: readonly SceneNode[], around: Mat3): void {
    for (const node of layers) {
      const children = this.graph.getChildren(node.id)
      const move = this.moved(node)
      const isUse = this.target.code.tag(node.writtenElement ?? -1) === 'use'
      // Shapes that were resized together each say their own size, or their strokes would grow.
      const together = move && (children.length === 0 || isUse || keepsSize(move))
      const own = together ? move : around
      if (node.writtenElement !== null) this.place(node, node.writtenElement, own)
      if (isUse) this.redrawAll(children)
      else this.places(children, own)
    }
  }

  /** Writes the shapes someone drew anew in what a `<use>` draws, which only it can move. */
  private redrawAll(layers: readonly SceneNode[]): void {
    for (const node of layers) {
      const origin = this.origin(node)
      this.measureAt(node)
      if (origin && node.writtenElement !== null)
        this.redraw(node, node.writtenElement, origin.layer)
      this.redrawAll(this.graph.getChildren(node.id))
    }
  }

  private place(node: SceneNode, id: number, move: Mat3): void {
    const { code } = this.target
    this.measureAt(node)
    const origin = this.origin(node)
    if (!origin || code.tag(id) === undefined) return
    if (this.redraw(node, id, origin.layer)) return
    // A group made in this edit is where the shapes put in it are.
    if (this.added.get(node.id) === null && node.childIds.length > 0) return
    const back = Matrix.invert(code.around(id))
    if (back) writePlace(this.target, id, Matrix.multiply(back, move, origin.written))
  }

  /** Writes the points of a shape someone changed; false for one that kept them. */
  private redraw(node: SceneNode, id: number, was: SceneNode): boolean {
    const { code, source } = this.target
    if (this.added.get(node.id) === null || !isRedrawn(was, node)) return false
    const toOwn = Matrix.invert(Matrix.multiply(code.around(id), code.ownMatrix(id)))
    if (!toOwn) return false
    const inside: Layers = {
      getNode: (other) => (other === this.root.id ? undefined : this.graph.getNode(other))
    }
    const place = Matrix.multiply(toOwn, getWorldMatrix(node, inside))
    const data = outlineData(node, place, code.decimals)
    if (code.tag(id) === 'path') code.write(id, 'd', data)
    else code.becomePath(source, id, data)
    return true
  }
}

const keepsSize = ([xx, yx, , xy, yy]: Mat3) =>
  Math.abs(xx - yy) < 1e-4 && Math.abs(yx + xy) < 1e-4 && Math.abs(Math.hypot(xx, xy) - 1) < 1e-4

/**
 * Writes what an edit did to the layers in the SVG `root`, whose element is `svg`, into its code,
 * as someone would who knows SVG: a color is a `fill`, a rectangle moves by its `x` and `y`, and
 * a group that moved whole has one `transform`.
 */
export function writeDrawing(
  graph: SceneGraph,
  root: SceneNode,
  before: DrawingBefore,
  added: AddedLayers,
  written: { source: HTMLSource; svg: number }
): void {
  new DrawingWriter(graph, root, before, added, written).write()
}
