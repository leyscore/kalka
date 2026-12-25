import { WHITE, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { parseSVGDocument } from '#core/io/formats/svg/document'
import { parseSVGSize, svgRootId } from '#core/io/formats/svg/metadata'
import { svgToVectorPaths, type SVGVectorizeResult } from '#core/vector/vectorize/svg/to-vectors'

import { addSVGLayers } from './layers'
import { svgImportFonts } from './text'

/** Where a drawing's layers go, and what is asked of the layer that holds them. */
export interface SVGPlacement extends Partial<Record<'x' | 'y', number>> {
  parentId: string
  /** The `id` of its `<svg>` names it otherwise. */
  name?: string
  /** Keep the frame of a drawing with nothing in it, as `figma.createNodeFromSvg` does. */
  keepEmpty?: boolean
  /** The frame around the drawing is left without its white fill. */
  transparent?: boolean
}

/** What SVG markup draws, read once and ready to become layers. */
export class SVGDrawing {
  readonly #name: string | null
  readonly #isSized: boolean
  readonly #content: SVGVectorizeResult | null
  readonly width: number
  readonly height: number

  private constructor(markup: string, defaultColor: string | undefined) {
    const size = parseSVGSize(markup)
    const choices = { defaultColor, preserveAspectRatio: true }
    this.width = size.width
    this.height = size.height
    this.#name = svgRootId(markup)
    this.#isSized = parseSVGSize(markup, { width: 0, height: 0 }).width > 0
    this.#content = svgToVectorPaths(markup, size, choices)
  }

  /** Reads markup, whose `currentColor` is `defaultColor`; null when it does not parse as SVG. */
  static read(markup: string, defaultColor?: string): SVGDrawing | null {
    return parseSVGDocument(markup) ? new SVGDrawing(markup, defaultColor) : null
  }

  /** The fonts of its text, to load before it is measured and placed. */
  get fonts() {
    return this.#content ? svgImportFonts(this.#content) : []
  }

  /** Adds its layers under one of their own, which it returns; null when it draws nothing. */
  addTo(graph: SceneGraph, placement: SVGPlacement): SceneNode | null {
    const { id } = this.#addRoot(graph, placement)
    let isKept = false
    try {
      if (this.#content) addSVGLayers(graph, id, this.#content)
      // Fitting the groups can remove the root itself, when it is a group left empty.
      const root = graph.getNode(id)
      if (!root || (root.childIds.length === 0 && !placement.keepEmpty)) return null
      isKept = true
      return root
    } finally {
      if (!isKept) graph.deleteNode(id)
    }
  }

  /**
   * A frame of its size, white unless it lets through what is behind; without a width, height
   * or viewBox, only a group.
   */
  #addRoot(
    graph: SceneGraph,
    { parentId, x = 0, y = 0, name, transparent }: SVGPlacement
  ): SceneNode {
    const called = name ?? this.#name
    if (!this.#isSized)
      return graph.createNode('GROUP', parentId, { name: called ?? 'Group', x, y })
    const { width, height } = this
    return graph.createNode('FRAME', parentId, {
      name: called ?? 'Frame',
      x,
      y,
      width,
      height,
      fills: transparent ? [] : [{ type: 'SOLID', color: WHITE, opacity: 1, visible: true }],
      clipsContent: true
    })
  }
}
