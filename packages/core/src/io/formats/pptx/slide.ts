import { fromUint8Array } from 'js-base64'
import type PptxGenJS from 'pptxgenjs'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { backgroundReason, isContainer, isShape, layerReason, slideReason } from './capability'
import type { PlacedLayer } from './placement'
import { shapesOf } from './shapes'
import { cornerRadius, firstVisibleFill, solid, transparency } from './style'
import { textBox } from './text'
import type { PPTXExportStats, PPTXPicture, PPTXRasterize } from './types'

/** What the slides of one file share. */
export interface Deck {
  graph: SceneGraph
  rasterize: PPTXRasterize
  /** Pixels per scene unit in pictures. */
  pictureScale: number
  stats: PPTXExportStats
}

/** Whether a layer is only an image, which PowerPoint lets people move and replace. */
function isPicture(node: SceneNode): boolean {
  const hasImage = node.fills.some(({ visible, type }) => visible && type === 'IMAGE')
  return hasImage && node.childIds.length === 0
}

/** Fills one slide with the layers of a frame, each counted as what it became. */
export class SlideWriter {
  readonly #deck: Deck
  readonly #slide: PptxGenJS.Slide
  readonly #place: (node: SceneNode) => PlacedLayer

  constructor(deck: Deck, slide: PptxGenJS.Slide, place: (node: SceneNode) => PlacedLayer) {
    this.#deck = deck
    this.#slide = slide
    this.#place = place
  }

  async write(frame: SceneNode): Promise<void> {
    const reason = slideReason(this.#deck.graph, frame)
    if (reason) return this.#addFallback(this.#place(frame), frame.opacity, reason)
    await this.#addBackground(this.#place(frame))
    await this.#addChildren(frame, frame.opacity)
  }

  /**
   * Draws what the slide's frame shows of its own. When only a picture can, it leaves the frame's
   * layers out: they are added after it, and would show twice.
   */
  async #addBackground(frame: PlacedLayer): Promise<void> {
    const { opacity } = frame.node
    const reason = backgroundReason(frame.node)
    if (reason) return this.#addFallback(frame, opacity, reason, { paintOnly: true })
    const background = plainBackground(frame)
    if (background) this.#slide.background = background
    else this.#addShapes(frame, opacity)
  }

  /** Adds the layers in `parent`, back to front; `opacity` is what they inherit. */
  async #addChildren(parent: SceneNode, opacity: number): Promise<void> {
    for (const id of parent.childIds) {
      const child = this.#deck.graph.getNode(id)
      if (child?.visible) await this.#addLayer(this.#place(child), opacity * child.opacity)
      else if (child) this.#deck.stats.skipped += 1
    }
  }

  async #addLayer(layer: PlacedLayer, opacity: number): Promise<void> {
    const { node } = layer
    const reason = layerReason(this.#deck.graph, layer)
    if (reason) await this.#addFallback(layer, opacity, reason)
    else if (node.type === 'TEXT') this.#addText(layer, opacity)
    else if (isPicture(node)) {
      await this.#addPicture(layer, opacity)
      this.#deck.stats.editable += 1
    } else {
      if (isShape(node)) this.#addShapes(layer, opacity)
      if (isContainer(node)) await this.#addChildren(node, opacity)
    }
  }

  #addShapes(layer: PlacedLayer, opacity: number): void {
    const shapes = shapesOf(layer, opacity)
    for (const { name, props } of shapes) this.#slide.addShape(name, props)
    if (shapes.length > 0) this.#deck.stats.editable += 1
  }

  #addText(layer: PlacedLayer, opacity: number): void {
    const box = textBox(layer, opacity)
    if (box) this.#slide.addText(box.runs, box.options)
    this.#deck.stats[box ? 'editable' : 'skipped'] += 1
  }

  /** Adds a picture of a layer PowerPoint cannot draw, and counts why. */
  async #addFallback(
    layer: PlacedLayer,
    opacity: number,
    reason: string,
    shown: Pick<PPTXPicture, 'paintOnly'> = {}
  ): Promise<void> {
    if (!(await this.#addPicture(layer, opacity, shown))) return
    const { stats } = this.#deck
    stats.fallback += 1
    stats.fallbackReasons[reason] = (stats.fallbackReasons[reason] ?? 0) + 1
  }

  /** Adds a picture of a layer over its box; false when it shows nothing. */
  async #addPicture(
    layer: PlacedLayer,
    opacity: number,
    shown: Pick<PPTXPicture, 'paintOnly'> = {}
  ): Promise<boolean> {
    const { rasterize, pictureScale: scale, stats } = this.#deck
    const png = await rasterize({ nodeId: layer.node.id, scale, ...shown })
    if (!png) {
      stats.skipped += 1
      return false
    }
    this.#slide.addImage({
      data: `data:image/png;base64,${fromUint8Array(png)}`,
      ...layer.box(),
      transparency: transparency(opacity)
    })
    return true
  }
}

/** The color a slide's own background can take over from its frame; null when it needs a shape. */
function plainBackground({ node, area }: PlacedLayer) {
  const fill = firstVisibleFill(node)
  if (fill?.type !== 'SOLID' || !area.isWholeSlide || cornerRadius(node) !== 0) return null
  const hasEdge =
    node.strokes.some(({ visible }) => visible) ||
    node.effects.some(({ visible, type }) => visible && type === 'INNER_SHADOW')
  return hasEdge ? null : solid(fill.color, node.opacity * fill.opacity)
}
