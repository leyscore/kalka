import { toUint8Array } from 'js-base64'

import { DEFAULT_INTER_VERSION } from '@kalka/scene-graph'
import type { SceneNode, SceneGraph, Fill, Stroke, InterVersion } from '@kalka/scene-graph'
import type { RenderColorSpace, ResolvedRenderColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

/* eslint-disable max-lines -- SkiaRenderer facade owns CanvasKit state and delegates domain drawing */
import { CANVAS_BG_COLOR, DEFAULT_FONT_SIZE, IS_BROWSER } from '#core/constants'
import type { FontResolutionSnapshot } from '#core/text/resolver'

import { createImageCache } from './images/cache'
import { ImagePreviewCache } from './images/previews'
import * as RenderColors from './renderer/colors'
import * as RendererFonts from './renderer/fonts'
import { destroyRenderer } from './renderer/lifecycle'
import { installRendererDomainMethods } from './renderer/methods'
import { initializeRendererPaints } from './renderer/paints'
import * as RenderPipeline from './renderer/pipeline'
import * as RendererState from './renderer/state'
import * as RenderText from './text'
import { createGlyphSilhouetteCache } from './text/derived'
import { TextPreparationCache } from './text/preparation-cache'
export type {
  MeasurementMode,
  OutlineMode,
  OverlayLayerId,
  PixelPreview,
  PresenceCursor,
  RenderOverlays,
  RulerTheme
} from './renderer/types'
import type {
  Path,
  CanvasKit,
  Surface,
  Canvas,
  Paint,
  Font,
  FontMgr,
  TypefaceFontProvider,
  SkPicture,
  ImageFilter,
  MaskFilter,
  RuntimeEffect,
  Paragraph
} from 'canvaskit-wasm'

export interface SubtreePictureCacheEntry {
  picture: SkPicture
  pageId: string | null
  sceneVersion: number
  positionPreviewVersion: number
  fontGeneration: number
}

export interface PendingFontNode {
  node: SceneNode
  keys: Set<string>
}

import type { RenderOverlays } from './renderer/types'

export class SkiaRenderer {
  ck: CanvasKit
  surface: Surface
  declare fillPaint: Paint
  diamondGradientEffect: RuntimeEffect | null = null
  declare strokePaint: Paint
  declare auxFill: Paint
  declare opacityPaint: Paint
  declare effectLayerPaint: Paint
  imageFilterCache = new Map<string, ImageFilter | null>()
  maskFilterCache = new Map<number, MaskFilter | null>()
  _tmpColor = new Float32Array(4)
  _tmpRect = new Float32Array(4)
  textFont: Font | null = null
  fontMgr: FontMgr | null = null
  fontProvider: TypefaceFontProvider | null = null
  fontsLoaded = false
  fontGeneration = 0
  onFontResolutionSettled:
    | ((snapshot: FontResolutionSnapshot, nodeIds: readonly string[]) => void)
    | undefined
  pendingFontNodes = new Map<string, PendingFontNode>()
  textPictureGenerations = new Map<string, { data: Uint8Array; generation: number }>()
  imageCache = createImageCache()
  viewportImageRendering = false
  imageMemoryGraph: SceneGraph | null = null
  imageMemoryPage: string | null = null
  onImagePreviewReady: (() => void) | null = null
  readonly imagePreviews = new ImagePreviewCache(() => this.onImagePreviewReady?.())
  vectorPathCache = new Map<string, Path[]>()
  vectorStrokePathCache = new Map<string, Path[]>()
  vectorStrokeOutlineCache = new Map<string, Path[]>()
  fillGeometryCache = new Map<string, Path[]>()
  strokeGeometryCache = new Map<string, Path[]>()
  /** Path-text glyph silhouettes (stroke-and-union, font units) keyed by blob hash + relative weight. */
  glyphSilhouetteCache = createGlyphSilhouetteCache()
  /** Colour space this renderer's surface presents; colours convert into it when painting. */
  presentationColorSpace: RenderColorSpace = 'srgb'
  /** The Inter of the document drawn last, which its text's `Inter` names. */
  interVersion: InterVersion = DEFAULT_INTER_VERSION
  nodePictureCache = new Map<string, SkPicture | null>()
  nodePictureCacheGenerations = new Map<string, number>()
  nodePictureCacheDependencies = new Map<string, readonly string[]>()
  subtreePictureCache = new Map<string, SubtreePictureCacheEntry>()
  subtreePictureCachePageId: string | null = null
  subtreePictureCacheSceneVersion = -1
  subtreePictureCachePositionPreviewVersion = -1
  subtreePictureCacheFontGeneration = -1
  readonly textPreparationCache = new TextPreparationCache()

  panX = 0
  panY = 0
  zoom = 1
  dpr = 1
  pageColor = CANVAS_BG_COLOR
  pageId: string | null = null

  boundEffectLayersToViewport = false
  worldViewport = { x: 0, y: 0, w: 0, h: 0 }
  _flashes: Array<{ nodeId: string; startTime: number }> = []
  _aiActiveNodes: Set<string> = new Set()
  _aiDoneFlashes: Array<{ nodeId: string; startTime: number }> = []

  readonly DEFAULT_FONT_SIZE = DEFAULT_FONT_SIZE

  declare renderNodeSelf: (
    canvas: Canvas,
    graph: SceneGraph,
    nodeId: string,
    overlays?: RenderOverlays
  ) => void
  declare renderNode: (
    canvas: Canvas,
    graph: SceneGraph,
    nodeId: string,
    overlays: RenderOverlays,
    parentAbsX?: number,
    parentAbsY?: number,
    hasTransformedAncestor?: boolean
  ) => void
  declare renderSection: (canvas: Canvas, node: SceneNode, graph: SceneGraph) => void
  declare renderComponentSet: (canvas: Canvas, node: SceneNode, graph: SceneGraph) => void
  declare renderShape: (canvas: Canvas, node: SceneNode, graph: SceneGraph) => void
  declare renderShapeUncached: (canvas: Canvas, node: SceneNode, graph: SceneGraph) => void
  declare renderEffects: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean,
    pass: 'behind' | 'front',
    shadowShapeChild?: SceneNode | null
  ) => void
  declare renderText: (canvas: Canvas, node: SceneNode, fill?: Fill) => void
  declare drawNodeFill: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean,
    fill?: Fill
  ) => void
  declare applyFill: (fill: Fill, node: SceneNode, graph: SceneGraph, fillIndex?: number) => boolean
  declare applyGradientFill: (fill: Fill, node: SceneNode, graph: SceneGraph) => void
  declare applyImageFill: (fill: Fill, node: SceneNode, graph: SceneGraph) => boolean
  declare drawArc: (canvas: Canvas, node: SceneNode, paint: Paint) => void
  declare drawNodeStroke: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean
  ) => void
  declare drawStrokeWithAlign: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean,
    align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  ) => void
  declare drawRRectStrokeWithAlign: (
    canvas: Canvas,
    rrect: Float32Array,
    node: SceneNode,
    stroke: Stroke
  ) => void
  declare drawIndividualSideStrokes: (
    canvas: Canvas,
    node: SceneNode,
    align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  ) => void
  declare strokeNodeShape: (canvas: Canvas, node: SceneNode, paint: Paint) => void
  declare makeNodeShapePath: (node: SceneNode, rect: Float32Array, hasRadius: boolean) => Path
  declare makePolygonPath: (node: SceneNode) => Path
  declare makeRRect: (node: SceneNode) => Float32Array
  declare makeRRectWithSpread: (node: SceneNode, spread: number) => Float32Array
  declare makeRRectWithOffset: (
    node: SceneNode,
    ox: number,
    oy: number,
    spread: number
  ) => Float32Array
  declare clipNodeShape: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean
  ) => void
  declare getVectorPaths: (node: SceneNode) => Path[] | null
  declare getFillGeometry: (node: SceneNode) => Path[] | null
  declare getStrokeGeometry: (node: SceneNode) => Path[] | null
  declare getCachedDropShadow: (
    dx: number,
    dy: number,
    sigma: number,
    color: Float32Array
  ) => ImageFilter
  declare getCachedBlur: (sigma: number) => ImageFilter
  declare getCachedDecalBlur: (sigma: number) => ImageFilter
  declare getCachedMaskBlur: (sigma: number) => MaskFilter
  declare applyClippedBlur: (
    canvas: Canvas,
    node: SceneNode,
    rect: Float32Array,
    hasRadius: boolean,
    sigma: number
  ) => void
  color4f(r: number, g: number, b: number, a: number): Float32Array {
    const c = this._tmpColor
    c[0] = r
    c[1] = g
    c[2] = b
    c[3] = a
    return c
  }

  ltrb(l: number, t: number, r: number, b: number): Float32Array {
    const rc = this._tmpRect
    rc[0] = l
    rc[1] = t
    rc[2] = r
    rc[3] = b
    return rc
  }

  isRectangularType(type: string): boolean {
    return (
      type === 'FRAME' ||
      type === 'RECTANGLE' ||
      type === 'ROUNDED_RECTANGLE' ||
      type === 'COMPONENT' ||
      type === 'INSTANCE' ||
      type === 'SECTION' ||
      type === 'GROUP'
    )
  }

  effectOverflow(node: SceneNode): number {
    let expand = 0
    for (const e of node.effects) {
      if (!e.visible) continue
      const blur = e.radius
      const spread = e.spread
      const ox = Math.abs(e.offset.x)
      const oy = Math.abs(e.offset.y)
      expand = Math.max(expand, blur + spread + ox, blur + spread + oy)
    }
    return expand
  }

  constructor(ck: CanvasKit, surface: Surface) {
    this.ck = ck
    this.surface = surface
    initializeRendererPaints(this)
  }

  getFontProvider(): TypefaceFontProvider | null {
    return RendererFonts.getFontProvider(this)
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  async loadFonts(onFallbackFontsLoaded?: () => void): Promise<void> {
    await RendererFonts.loadFonts(this, onFallbackFontsLoaded)
  }

  syncFontGeneration(): void {
    RendererFonts.syncFontGeneration(this)
  }

  trackFontDemand(node: SceneNode, key: string): void {
    RendererFonts.trackFontDemand(this, node, key)
  }

  isTextPictureCurrent(node: SceneNode): boolean {
    return RendererFonts.isTextPictureCurrent(this, node)
  }

  async prepareForExport(graph: SceneGraph, pageId: string, nodeIds: string[]): Promise<void> {
    return RendererFonts.prepareForExport(this, graph, pageId, nodeIds)
  }

  replaceSurface(surface: Surface): void {
    this.surface.delete()
    this.surface = surface
  }

  invalidateAllPictures(): void {
    RendererState.invalidateAllPictures(this)
  }

  /** Draws text with `graph`'s Inter from now on; text drawn with the other is drawn again. */
  useDocumentFonts(graph: SceneGraph): void {
    if (graph.interVersion === this.interVersion) return
    this.interVersion = graph.interVersion
    this.invalidateAllPictures()
  }

  /** Drops `nodeId`'s cached drawing; `changedKeys`, when known, lets text keep its glyph coverage. */
  invalidateNodePicture(nodeId: string, changedKeys?: readonly (keyof SceneNode)[]): void {
    RendererState.invalidateNodePicture(this, nodeId, changedKeys)
  }

  flashNode(nodeId: string): void {
    RendererState.flashNode(this, nodeId)
  }

  aiMarkActive(nodeIds: string[]): void {
    RendererState.aiMarkActive(this, nodeIds)
  }

  aiMarkDone(nodeIds: string[]): void {
    RendererState.aiMarkDone(this, nodeIds)
  }

  aiFlashDone(nodeIds: string[]): void {
    RendererState.aiFlashDone(this, nodeIds)
  }

  aiClearActive(): void {
    RendererState.aiClearActive(this)
  }

  aiClearAll(): void {
    RendererState.aiClearAll(this)
  }

  get hasActiveFlashes(): boolean {
    return RendererState.hasActiveFlashes(this)
  }

  renderSceneToCanvas(canvas: Canvas, graph: SceneGraph, pageId: string): void {
    RenderPipeline.renderSceneToCanvas(this, canvas, graph, pageId)
  }

  invalidateVectorPath(nodeId: string): void {
    for (const cache of [this.vectorPathCache, this.vectorStrokePathCache]) {
      const old = cache.get(nodeId)
      if (!old) continue
      for (const p of old) p.delete()
      cache.delete(nodeId)
    }
    for (const [key, paths] of this.vectorStrokeOutlineCache) {
      if (!key.startsWith(`${nodeId}|`)) continue
      for (const p of paths) p.delete()
      this.vectorStrokeOutlineCache.delete(key)
    }
    for (const cache of [this.fillGeometryCache, this.strokeGeometryCache]) {
      const oldGeom = cache.get(nodeId)
      if (oldGeom) {
        for (const p of oldGeom) p.delete()
        cache.delete(nodeId)
      }
    }
  }

  measureTextNode(node: SceneNode, maxWidth?: number): { width: number; height: number } | null {
    return RenderText.measureTextNode(this, node, maxWidth)
  }

  nodeFontReadiness(node: SceneNode): RenderText.NodeFontReadiness {
    return RenderText.nodeFontReadiness(this, node)
  }

  isNodeFontLoaded(node: SceneNode): boolean {
    return RenderText.isNodeFontLoaded(this, node)
  }

  buildTextPicture(node: SceneNode): Uint8Array | null {
    return RenderText.buildTextPicture(this, node)
  }

  buildParagraph(
    node: SceneNode,
    color?: Float32Array,
    opts?: RenderText.ParagraphBuildOptions
  ): Paragraph {
    return RenderText.buildParagraph(this, node, color, opts)
  }

  resolveFillColorInfo(
    fill: Fill,
    fillIndex: number,
    node: SceneNode,
    graph: SceneGraph
  ): ResolvedRenderColor {
    return RenderColors.resolveFillColorInfo(
      fill,
      fillIndex,
      node,
      graph,
      this.presentationColorSpace
    )
  }

  resolveFillColor(fill: Fill, fillIndex: number, node: SceneNode, graph: SceneGraph): Color {
    return RenderColors.resolveFillColor(fill, fillIndex, node, graph, this.presentationColorSpace)
  }

  resolveStrokeColorInfo(
    stroke: Stroke,
    strokeIndex: number,
    node: SceneNode,
    graph: SceneGraph
  ): ResolvedRenderColor {
    return RenderColors.resolveStrokeColorInfo(
      stroke,
      strokeIndex,
      node,
      graph,
      this.presentationColorSpace
    )
  }

  resolveStrokeColor(
    stroke: Stroke,
    strokeIndex: number,
    node: SceneNode,
    graph: SceneGraph
  ): Color {
    return RenderColors.resolveStrokeColor(
      stroke,
      strokeIndex,
      node,
      graph,
      this.presentationColorSpace
    )
  }

  /**
   * Browser fallback for raster formats CanvasKit cannot encode itself
   * (this build returns null from `encodeToBytes` for JPEG/WEBP). Routes the
   * RGBA pixels through an HTMLCanvasElement so `toDataURL` does the encoding.
   * Returns null outside the browser or if encoding fails.
   */
  encodeRasterFallback(
    pixels: Uint8Array,
    width: number,
    height: number,
    format: 'JPG' | 'WEBP',
    quality: number
  ): Uint8Array | null {
    if (!IS_BROWSER) return null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      const imageData = ctx.createImageData(width, height)
      imageData.data.set(pixels)
      ctx.putImageData(imageData, 0, 0)
      const mime = format === 'JPG' ? 'image/jpeg' : 'image/webp'
      const dataURL = canvas.toDataURL(mime, quality / 100)
      // Browsers silently return a PNG data URL when the requested encoder is
      // unsupported; reject that so we never write PNG bytes under a .jpg/.webp file.
      if (!dataURL.startsWith(`data:${mime}`)) return null
      const base64 = dataURL.split(',')[1]
      if (!base64) return null
      return toUint8Array(base64)
    } catch (err) {
      console.warn('Raster encode fallback failed:', err)
      return null
    }
  }

  destroyed: boolean = false

  destroy(): void {
    destroyRenderer(this)
  }
}

installRendererDomainMethods(SkiaRenderer.prototype)
