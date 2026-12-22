import { groupBy } from 'es-toolkit/array'

import {
  fitEnclosingGroups,
  type Fill,
  type SceneGraph,
  type SceneNode,
  type VectorNetwork
} from '@kalka/scene-graph'
import type { Mat3 } from '@kalka/scene-graph/matrix'

import { BLACK } from '#core/constants'
import type { SVGElementLayer } from '#core/icons/types'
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
    this.enter(path, (parentId, { name, opacity }) => {
      const look = { opacity, ...vectorizedPathPaints(path) }
      if (this.vector(parentId, name, path.vectorNetwork, look)) this.filled.add(parentId)
    })
  }

  /** Adds a `<text>`; one with several pieces is a group of them, as in Figma. */
  addText(text: VectorizedText): void {
    const { pieces, matrix } = text
    this.enter(text, (parentId, { name, opacity }) => {
      if (pieces.length === 1) {
        this.text(parentId, pieces[0], matrix, name ? { name, opacity } : { opacity })
      } else {
        const groupId = this.group(parentId, { name: name ?? 'Group', opacity })
        this.filled.add(groupId)
        for (const piece of pieces) this.text(groupId, piece, matrix)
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

    for (const { key, name, opacity, clip } of enclosing.slice(this.open.length)) {
      const parentId = this.clipped(this.innermost(), clip, clips)
      const groupId = this.group(parentId, { name: name ?? 'Group', opacity })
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
