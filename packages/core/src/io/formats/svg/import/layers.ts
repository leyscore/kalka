import { groupBy } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

import {
  cornersIn,
  fitEnclosingGroups,
  getNodeLocalMatrix,
  localTransformFromWorld,
  slantedBox,
  slantOf,
  type Fill,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { BLACK } from '#core/constants'
import type { SVGElementLayer } from '#core/icons/types'
import { placedVector, turnedVector, vectorizedPathPaints } from '#core/vector/vectorize/placement'
import type {
  SVGVectorizeResult,
  VectorizedClip,
  VectorizedPath,
  VectorizedText,
  VectorizedTextPiece
} from '#core/vector/vectorize/svg/to-vectors'
import { svgMatrix, turnOf } from '#core/vector/vectorize/svg/transform'
import type { SVGViewport } from '#core/vector/vectorize/svg/viewport'

import { placedText } from './text'

/** An SVG element whose layers are still being added, with the group that takes them. */
interface OpenElement {
  key: number
  groupId: string
}

/**
 * The kind of layer a person would draw a `<rect>` or `<circle>` of a page with, turned or not;
 * null for any other shape, which is a vector.
 */
function writtenShape(
  { element, tag, radius }: SVGElementLayer,
  matrix: Mat3
): { type: 'ELLIPSE' | 'RECTANGLE'; corners?: Partial<SceneNode> } | null {
  const [scaleX, skewX, , skewY, scaleY] = matrix
  if (element === undefined || turnOf(matrix) === null) return null
  if (tag === 'circle' || tag === 'ellipse') return { type: 'ELLIPSE' }
  if (tag !== 'rect' || radius === undefined) return null
  if (radius === 0) return { type: 'RECTANGLE' }
  const across = Math.hypot(scaleX, skewY)
  if (Math.abs(across - Math.hypot(skewX, scaleY)) > 1e-4 * across) return null
  const corner = radius * across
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
  /** The groups of elements that a transform turns or skews, outer ones first. */
  private readonly turned: { groupId: string; matrix: Mat3 }[] = []

  constructor(
    private readonly graph: SceneGraph,
    private readonly rootId: string,
    private readonly viewport: SVGViewport
  ) {}

  addPath(path: VectorizedPath): void {
    this.enter(path, (parentId, element) => {
      const { name, opacity } = element
      const { slant } = path
      const look = { opacity, slant, ...vectorizedPathPaints(path), ...writtenAs(element) }
      const shape = writtenShape(element, path.matrix)
      const drawn = turnedVector(path.vectorNetwork, path.turn)
      if (shape)
        this.graph.createNode(shape.type, parentId, {
          ...omit(drawn, ['vectorNetwork']),
          ...look,
          ...shape.corners
        })
      else if (path.vectorNetwork.vertices.length === 0) return
      else this.graph.createNode('VECTOR', parentId, { name: name ?? 'Vector', ...drawn, ...look })
      this.filled.add(parentId)
    })
  }

  /** Adds a text layer, or a group of them when the element places its text in several spots. */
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
    for (const { groupId, matrix } of this.turned.toReversed()) this.turn(groupId, matrix)
    if (this.turned.length > 0) fitEnclosingGroups(this.graph, [...this.filled])
  }

  /** Turns a group as its element is, or slants its outline, and leaves what it holds in place. */
  private turn(groupId: string, matrix: Mat3): void {
    const { graph } = this
    const group = graph.getNode(groupId)
    if (!group) return
    const children = graph.getChildren(groupId)
    const rotation = turnOf(matrix)
    if (rotation === null) {
      const [xx, yx, , xy, yy] = matrix
      const around = slantedBox([xx, yx, 0, xy, yy, 0, 0, 0, 1], cornersIn(children))
      if (around) graph.updateNode(groupId, { slant: slantOf(around, group) })
      return
    }
    const was = getNodeLocalMatrix(group)
    const now = getNodeLocalMatrix({ ...group, rotation })
    graph.updateNode(groupId, { rotation })
    for (const child of children) {
      const place = Matrix.multiply(was, getNodeLocalMatrix(child))
      const placed = localTransformFromWorld(child, place, now)
      if (placed) graph.updateNode(child.id, placed)
    }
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
      if (around.element === undefined) continue
      const matrix = svgMatrix(around.transform, this.viewport)
      if (turnOf(matrix) !== 0) this.turned.push({ groupId, matrix })
    }
    add(this.clipped(this.innermost(), element.clip, clips), element)
  }

  private innermost(): string {
    return this.open.at(-1)?.groupId ?? this.rootId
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
      if (shape.vertices.length > 0)
        this.graph.createNode('VECTOR', maskId, { name: 'Vector', ...placedVector(shape), fills })
    }
    this.filled.add(maskId)
    return wrapperId
  }
}

/**
 * Makes layers of an SVG that match its structure: groups for `<g>` and for clips, vectors, texts,
 * all named after their `id`. The size of a group comes last, once its layers are in.
 */
export function addSVGLayers(
  graph: SceneGraph,
  rootId: string,
  { paths, texts, viewport }: Pick<SVGVectorizeResult, 'paths' | 'texts' | 'viewport'>
): void {
  const builder = new SVGLayerBuilder(graph, rootId, viewport)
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
