import type {
  Canvas,
  CanvasKit,
  Paragraph,
  Surface,
  TypefaceFontProvider
} from 'canvaskit-wasm'

import {
  DEFAULT_INTER_VERSION,
  type Fill,
  type InterVersion,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import type { Color, Size, Vector } from '@kalka/scene-graph/primitives'

import { CANVAS_BG_COLOR } from '#core/constants'
import { withTextMeasurer } from '#core/layout/text-measurement'
import { fontManager } from '#core/text/fonts'
import { prepareGraphFonts } from '#core/text/prepare'
import type { FontResolutionSettled } from '#core/text/resolver'

import { FilterCache } from './effects/filters'
import { Brushes } from './paint/brushes'
import { Gradients } from './paint/gradient'
import { FillImages } from './paint/images'
import { resolveFillColor } from './renderer/colors'
import { encodeInBrowser } from './renderer/encode'
import { AwaitedText, loadRendererFonts } from './renderer/fonts'
import { LayerMarks } from './renderer/marks'
import { LayerPictures } from './renderer/picture'
import { renderNode, renderPage } from './scene'
import { NodePaths } from './shape/node-paths'
import {
  buildParagraph,
  isNodeFontLoaded,
  measureTextNode,
  nodeFontReadiness,
  type NodeFontReadiness,
  type ParagraphBuildOptions
} from './text'
import { changesShaping } from './text/paragraph-inputs'
import { TextPreparationCache } from './text/preparation-cache'
import { ThickGlyphs } from './text/saved-glyphs'

export type {
  MeasurementMode,
  OutlineMode,
  OverlayLayerId,
  PixelPreview,
  PresenceCursor,
  RenderOverlays,
  RulerTheme
} from './renderer/types'

/**
 * Draws layers with Skia, for what the page's own canvas does not draw: raster exports,
 * thumbnails and previews, and the geometry of boolean operations. It holds the native objects
 * drawing needs over and over; how each part of a layer is drawn is in the folders beside it.
 */
export class SkiaRenderer extends LayerMarks {
  readonly brushes: Brushes
  readonly gradients: Gradients
  readonly images: FillImages
  readonly filters: FilterCache
  readonly paths: NodePaths
  readonly pictures: LayerPictures
  readonly thickGlyphs: ThickGlyphs
  readonly textPreparationCache = new TextPreparationCache()
  readonly awaitedText = new AwaitedText()

  fontProvider: TypefaceFontProvider | null = null
  fontsLoaded = false
  /** Counts changes to the loaded fonts, so what was drawn with fewer is drawn again. */
  fontGeneration = 0
  onFontResolutionSettled: FontResolutionSettled | undefined
  /** The Inter of the document drawn last, which its text's `Inter` names. */
  interVersion: InterVersion = DEFAULT_INTER_VERSION

  zoom = 1
  dpr = 1
  pageColor = CANVAS_BG_COLOR
  pageId: string | null = null

  private destroyed = false

  constructor(
    readonly ck: CanvasKit,
    readonly surface: Surface
  ) {
    super()
    this.brushes = new Brushes(ck)
    this.gradients = new Gradients(ck)
    this.images = new FillImages(ck)
    this.filters = new FilterCache(ck)
    this.paths = new NodePaths(ck)
    this.pictures = new LayerPictures(ck)
    this.thickGlyphs = new ThickGlyphs(ck)
  }

  /** Draws a layer and what is in it; `parent` is where its parent's corner is on the page. */
  renderNode(
    canvas: Canvas,
    graph: SceneGraph,
    nodeId: string,
    parent: Partial<Vector> = {}
  ): void {
    renderNode(this, canvas, graph, nodeId, parent)
  }

  /** Draws every layer of a page. */
  renderSceneToCanvas(canvas: Canvas, graph: SceneGraph, pageId: string): void {
    this.useDocumentFonts(graph)
    renderPage(this, canvas, graph, pageId)
  }

  async loadFonts(onArrived?: () => void): Promise<void> {
    await loadRendererFonts(this, onArrived)
  }

  /** Loads the fonts of layers and lays their page out again with them. */
  async prepareForExport(graph: SceneGraph, pageId: string, nodeIds: string[]): Promise<void> {
    const { computeAllLayouts } = await import('#core/layout')
    await prepareGraphFonts(graph, nodeIds)
    this.syncFontGeneration()
    this.useDocumentFonts(graph)
    withTextMeasurer(this.measureTextNode.bind(this), () =>
      graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, pageId))
    )
  }

  syncFontGeneration(): void {
    this.fontGeneration = fontManager.generation()
  }

  /** Draws text with `graph`'s Inter from now on; text drawn with the other is drawn again. */
  useDocumentFonts({ interVersion }: SceneGraph): void {
    if (interVersion === this.interVersion) return
    this.interVersion = interVersion
    this.invalidateAllPictures()
  }

  trackFontDemand(node: SceneNode, key: string): void {
    this.awaitedText.track(node, key)
  }

  isTextPictureCurrent(node: SceneNode): boolean {
    return this.awaitedText.isPictureCurrent(node, this.fontGeneration)
  }

  nodeFontReadiness(node: SceneNode): NodeFontReadiness {
    return nodeFontReadiness(this, node)
  }

  isNodeFontLoaded(node: SceneNode): boolean {
    return isNodeFontLoaded(this, node)
  }

  measureTextNode(node: SceneNode, maxWidth?: number): Size | null {
    return measureTextNode(this, node, maxWidth)
  }

  buildParagraph(
    node: SceneNode,
    color?: Float32Array,
    options?: ParagraphBuildOptions
  ): Paragraph {
    return buildParagraph(this, node, color, options)
  }

  resolveFillColor(fill: Fill, index: number, node: SceneNode, graph: SceneGraph): Color {
    return resolveFillColor(fill, index, node, graph, 'srgb')
  }

  invalidateAllPictures(): void {
    this.textPreparationCache.clear()
    this.pictures.clear()
  }

  /** Drops `nodeId`'s cached drawing; `changedKeys`, when known, lets text keep its glyph coverage. */
  invalidateNodePicture(nodeId: string, changedKeys?: readonly (keyof SceneNode)[]): void {
    const keepShaping = changedKeys !== undefined && !changesShaping(changedKeys)
    this.textPreparationCache.deleteNode(nodeId, { keepShaping })
    this.pictures.drop(nodeId)
  }

  invalidateVectorPath(nodeId: string): void {
    this.paths.drop(nodeId)
  }

  encodeRasterFallback(...image: Parameters<typeof encodeInBrowser>): Uint8Array | null {
    return encodeInBrowser(...image)
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.invalidateAllPictures()
    for (const cache of [this.images, this.paths, this.thickGlyphs, this.filters]) cache.clear()
    this.gradients.delete()
    this.brushes.delete()
    if (this.fontProvider) {
      // Without a provider to name, this would detach those of every other renderer.
      fontManager.detachProvider(this.fontProvider)
      this.fontProvider.delete()
    }
    this.fontProvider = null
    this.fontsLoaded = false
    this.surface.delete()
  }
}
