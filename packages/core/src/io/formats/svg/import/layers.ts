import { groupBy } from 'es-toolkit/array'

import {
  fitEnclosingGroups,
  type Fill,
  type SceneGraph,
  type SceneNode,
  type VectorNetwork
} from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import { transformVectorNetwork } from '@kalka/scene-graph/vector-network'

import { BLACK } from '#core/constants'
import type { SVGElementLayer } from '#core/icons/types'
import { computeAccurateBounds } from '#core/vector/segment'
import { placedVector, vectorizedPathPaints } from '#core/vector/vectorize/placement'
import type {
  SVGVectorizeResult,
  VectorizedClip,
  VectorizedPath,
  VectorizedText,
  VectorizedTextPiece
} from '#core/vector/vectorize/svg/to-vectors'

import { placedText } from './text'

/** An SVG element whose layers are still being added, with the group that takes them. */
interface OpenElement {
  key: number
  groupId: string
}

/** The degrees a matrix turns a shape by without skewing it; null when it does. */
function turnOf([scaleX, skewX, , skewY, scaleY]: Mat3): number | null {
  if (skewX === 0 && skewY === 0) return 0
  const isTurned = Math.abs(scaleX - scaleY) < 1e-6 && Math.abs(skewX + skewY) < 1e-6
  return isTurned ? (Math.atan2(skewY, scaleX) * 180) / Math.PI : null
}

/** The box of a shape before it is turned about its middle, which is how layers are turned. */
function turnedBox(network: VectorNetwork, rotation: number): Partial<SceneNode> {
  const back = Matrix.rotated((-rotation * Math.PI) / 180)
  const { x, y, width, height } = computeAccurateBounds(
    rotation === 0 ? network : transformVectorNetwork(back, network)
  )
  const undo = Matrix.rotated((rotation * Math.PI) / 180)
  const middle = Matrix.mapPoint(undo, { x: x + width / 2, y: y + height / 2 })
  return { x: middle.x - width / 2, y: middle.y - height / 2, width, height, rotation }
}

/**
 * The kind of layer a person would draw a `<rect>` or `<circle>` of a page with, turned or not;
 * null for any other shape, which is a vector.
 */
function writtenShape(
  { element, tag, radius }: SVGElementLayer,
  matrix: Mat3
): { type: 'ELLIPSE' | 'RECTANGLE'; corners?: Partial<SceneNode> } | null {
  const [scaleX, skewX, , , scaleY] = matrix
  if (element === undefined || turnOf(matrix) === null) return null
  if (tag === 'circle' || tag === 'ellipse') return { type: 'ELLIPSE' }
  if (tag !== 'rect' || radius === undefined) return null
  if (radius === 0) return { type: 'RECTANGLE' }
  if (Math.abs(Math.abs(scaleX) - Math.abs(scaleY)) > 1e-6) return null
  const corner = radius * Math.hypot(scaleX, skewX)
  return {
    type: 'RECTANGLE',
    corners: {
      cornerRadius: corner,
      topLeftRadius: corner,
      topRightRadius: corner,
      bottomRightRadius: corner,
      bottomLeftRadius: corner
    }
  }
}

/** What the layer of an element of a page keeps of it: which one it is, and a name to tell it by. */
function writtenAs({ element, name, tag }: SVGElementLayer): Partial<SceneNode> {
  return element === undefined ? {} : { writtenElement: element, name: name ?? tag }
}

/**
 * Adds an SVG's paths and texts under one layer, in drawing order. Each says which elements it
 * was drawn in, so the groups of those it shares with the one before it stay open.
 */
class SVGLayerBuilder {
  private open: OpenElement[] = []
  /** Every group that was given a layer, to fit once all its layers are in. */
  private readonly filled = new Set<string>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly rootId: string
  ) {}

  addPath(path: VectorizedPath): void {
    this.enter(path, (parentId, element) => {
      const { name, opacity } = element
      const look = { opacity, ...vectorizedPathPaints(path), ...writtenAs(element) }
      const shape = writtenShape(element, path.matrix)
      if (shape)
        this.graph.createNode(shape.type, parentId, {
          ...turnedBox(path.vectorNetwork, turnOf(path.matrix) ?? 0),
          ...look,
          ...shape.corners
        })
      else if (!this.vector(parentId, name, path.vectorNetwork, look)) return
      this.filled.add(parentId)
    })
  }

  /** Adds a `<text>`; one with several pieces is a group of them, as in Figma. */
  addText(text: VectorizedText): void {
    const { pieces, matrix } = text
    this.enter(text, (parentId, element) => {
      const { name, opacity } = element
      const written = writtenAs(element)
      if (pieces.length === 1) {
        this.text(parentId, pieces[0], matrix, { ...(name && { name }), opacity, ...written })
      } else {
        const groupId = this.group(parentId, { name: name ?? 'Group', opacity, ...written })
        this.filled.add(groupId)
        for (const piece of pieces)
          this.text(groupId, piece, matrix, { writtenElement: piece.element ?? null })
      }
      this.filled.add(parentId)
    })
  }

  private text(
    parentId: string,
    piece: VectorizedTextPiece,
    matrix: Mat3,
    look?: Partial<SceneNode>
  ) {
    const { layout, place } = placedText(piece, matrix)
    const layer = this.graph.createNode('TEXT', parentId, { name: layout.text, ...look, ...layout })
    this.graph.updateNode(layer.id, place(layer))
  }

  fitGroups(): void {
    fitEnclosingGroups(this.graph, [...this.filled])
  }

  /** Opens the groups `drawn` sits in, then adds its layer to the innermost one. */
  private enter(
    { elements, clips }: Pick<VectorizedPath, 'elements' | 'clips'>,
    add: (parentId: string, element: SVGElementLayer) => void
  ): void {
    const element = elements.at(-1)
    if (!element) return
    const enclosing = elements.slice(0, -1)
    const left = this.open.findIndex(({ key }, depth) => enclosing.at(depth)?.key !== key)
    if (left !== -1) this.open.length = left

    for (const around of enclosing.slice(this.open.length)) {
      const { key, name, opacity, clip } = around
      const parentId = this.clipped(this.innermost(), clip, clips)
      const groupId = this.group(parentId, { name: name ?? 'Group', opacity, ...writtenAs(around) })
      this.open.push({ key, groupId })
    }
    add(this.clipped(this.innermost(), element.clip, clips), element)
  }

  private innermost(): string {
    return this.open.at(-1)?.groupId ?? this.rootId
  }

  /** Adds a vector drawing `network`; false when there is nothing to draw. */
  private vector(
    parentId: string,
    name: string | null,
    network: VectorNetwork,
    look: Partial<SceneNode>
  ): boolean {
    if (network.vertices.length === 0) return false
    const props = { ...placedVector(network), name: name ?? 'Vector', ...look }
    this.graph.createNode('VECTOR', parentId, props)
    return true
  }

  private group(parentId: string, props: Partial<SceneNode>): string {
    return this.graph.createNode('GROUP', parentId, { x: 0, y: 0, ...props }).id
  }

  /**
   * Where the layers of an element go: in `parentId`, or for a clipped element in Figma's clip
   * wrapper, a group that starts with a mask drawn from the clip's shapes.
   */
  private clipped(
    parentId: string,
    index: number | null,
    clips: readonly VectorizedClip[] | undefined
  ): string {
    const clip = index === null ? undefined : clips?.at(index)
    if (!clip?.shapes.length) return parentId
    const wrapperId = this.group(parentId, { name: 'Clip path group' })
    const mask = { name: clip.id, isMask: true, maskType: 'VECTOR' } as const
    const maskId = this.group(wrapperId, mask)
    for (const shape of clip.shapes) {
      const fills: Fill[] = [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }]
      this.vector(maskId, null, shape, { fills })
    }
    this.filled.add(maskId)
    return wrapperId
  }
}

/**
 * Builds the layers Figma makes from SVG: a group per `<g>`, a vector per shape and a text layer
 * per text, each named by its `id`, and a clip group around anything clipped. Groups are fitted
 * to their layers last.
 */
export function addSVGLayers(
  graph: SceneGraph,
  rootId: string,
  { paths, texts }: Pick<SVGVectorizeResult, 'paths' | 'texts'>
): void {
  const builder = new SVGLayerBuilder(graph, rootId)
  const textsBefore = groupBy(texts, ({ pathIndex }) => pathIndex)
  const addTextsBefore = (index: number) => {
    for (const text of textsBefore[index] ?? []) builder.addText(text)
  }
  for (const [index, path] of paths.entries()) {
    addTextsBefore(index)
    builder.addPath(path)
  }
  addTextsBefore(paths.length)
  builder.fitGroups()
}
