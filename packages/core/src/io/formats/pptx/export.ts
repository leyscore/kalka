import { fromUint8Array } from 'js-base64'

import {
  getWorldMatrix,
  TransformMatrix,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { backgroundReason, isContainer, isShape, layerReason, slideReason } from './capability'
import { nodeBox } from './geometry'
import { makeIsolatedRasterize } from './rasterize'
import { addShape } from './shapes'
import type { SlideContext } from './slide'
import { cornerRadius, firstVisibleFill, solid, transparency } from './style'
import { addText } from './text'
import type { PPTXExportOptions, PPTXExportStats, PPTXRasterizeOptions } from './types'

/** PowerPoint's widescreen width, and the width of a slide taller than it is wide, in inches. */
const WIDE = 13.333
const TALL = 7.5

const LAYOUT = 'SCENE'

/** Adds a picture of a layer over its box; false when it shows nothing. */
async function addPicture(
  ctx: SlideContext,
  node: SceneNode,
  opacity: number,
  options?: PPTXRasterizeOptions
): Promise<boolean> {
  const png = await ctx.rasterize([node.id], ctx.fallbackScale, options)
  if (!png) {
    ctx.stats.skipped += 1
    return false
  }
  ctx.slide.addImage({
    data: `data:image/png;base64,${fromUint8Array(png)}`,
    ...nodeBox(ctx, node),
    transparency: transparency(opacity)
  })
  return true
}

/** Adds a picture of a layer PowerPoint cannot draw, and counts why. */
async function addFallback(
  ctx: SlideContext,
  node: SceneNode,
  opacity: number,
  reason: string,
  options?: PPTXRasterizeOptions
): Promise<void> {
  if (!(await addPicture(ctx, node, opacity, options))) return
  const { stats } = ctx
  stats.fallback += 1
  stats.fallbackReasons[reason] = (stats.fallbackReasons[reason] ?? 0) + 1
}

/** Whether a layer is only an image, which PowerPoint lets people move and replace. */
function isPicture(node: SceneNode): boolean {
  const hasImage = node.fills.some(({ visible, type }) => visible && type === 'IMAGE')
  return hasImage && node.childIds.length === 0
}

/** Adds the layers in `parent`, back to front; `opacity` is what they inherit. */
async function addChildren(ctx: SlideContext, parent: SceneNode, opacity: number): Promise<void> {
  for (const id of parent.childIds) {
    const child = ctx.graph.getNode(id)
    if (child) await addLayer(ctx, child, opacity)
  }
}

async function addLayer(ctx: SlideContext, node: SceneNode, inherited: number): Promise<void> {
  if (!node.visible) {
    ctx.stats.skipped += 1
    return
  }
  const opacity = inherited * node.opacity
  const reason = layerReason(ctx, node)
  if (reason) {
    await addFallback(ctx, node, opacity, reason)
  } else if (node.type === 'TEXT') {
    addText(ctx, node, opacity)
  } else if (isPicture(node)) {
    await addPicture(ctx, node, opacity)
    ctx.stats.editable += 1
  } else {
    if (isShape(node)) addShape(ctx, node, opacity)
    if (isContainer(node)) await addChildren(ctx, node, opacity)
  }
}

/** The color a slide's own background can take over from its frame; null when it needs a shape. */
function plainBackground(ctx: SlideContext, root: SceneNode) {
  const fill = firstVisibleFill(root)
  if (fill?.type !== 'SOLID' || !ctx.isFilled || cornerRadius(root) !== 0) return null
  const hasEdge =
    root.strokes.some(({ visible }) => visible) ||
    root.effects.some(({ visible, type }) => visible && type === 'INNER_SHADOW')
  return hasEdge ? null : solid(fill.color, root.opacity * fill.opacity)
}

/**
 * Draws what the slide's frame shows of its own. When only a picture can, it leaves the frame's
 * layers out: they are added after it, and would show twice.
 */
async function addBackground(ctx: SlideContext, root: SceneNode): Promise<void> {
  const reason = backgroundReason(root)
  if (reason) {
    await addFallback(ctx, root, root.opacity, reason, { paintOnly: true })
    return
  }
  const background = plainBackground(ctx, root)
  if (background) ctx.slide.background = background
  else addShape(ctx, root, root.opacity)
}

async function fillSlide(ctx: SlideContext, root: SceneNode): Promise<void> {
  const reason = slideReason(ctx.graph, root)
  if (reason) {
    await addFallback(ctx, root, root.opacity, reason)
    return
  }
  await addBackground(ctx, root)
  await addChildren(ctx, root, root.opacity)
}

/** A layer's size, at least a pixel, since a slide is measured by it. */
function sizeOf({ width, height }: SceneNode): Size {
  return { width: Math.max(width, 1), height: Math.max(height, 1) }
}

/** Every slide's size in inches: PowerPoint has one for the whole file, so the first sets it. */
function slideSize(first: SceneNode): Size {
  const { width, height } = sizeOf(first)
  const across = width >= height ? WIDE : TALL
  return { width: across, height: across * (height / width) }
}

/** Where a slide shows a layer: as large as fits, in the middle. */
function placement(graph: SceneGraph, root: SceneNode, slide: Size) {
  const { width, height } = sizeOf(root)
  const inchesPerPx = Math.min(slide.width / width, slide.height / height)
  const offsetX = (slide.width - width * inchesPerPx) / 2
  const offsetY = (slide.height - height * inchesPerPx) / 2
  return {
    graph,
    pxPerInch: 1 / inchesPerPx,
    toSlideSpace: TransformMatrix.invert(getWorldMatrix(root, graph)) ?? TransformMatrix.identity(),
    offsetX,
    offsetY,
    isFilled: Math.abs(offsetX) < 1e-6 && Math.abs(offsetY) < 1e-6
  }
}

/**
 * A PowerPoint file with a slide per layer given, null when none is visible. Text, boxes,
 * ellipses, lines, and images become PowerPoint's own elements, which people can edit; whatever
 * it has no element for is a picture. Sizes are converted exactly, at 96 pixels or 72 points to
 * the inch.
 */
export async function renderNodesToPPTX(
  graph: SceneGraph,
  _pageId: string,
  nodeIds: string[],
  options: PPTXExportOptions = {}
): Promise<Uint8Array | null> {
  const roots = nodeIds.flatMap((id) => graph.getNode(id) ?? []).filter(({ visible }) => visible)
  const first = roots.at(0)
  if (!first) return null

  const { default: Presentation } = await import('pptxgenjs')
  const file = new Presentation()
  const size = slideSize(first)
  file.defineLayout({ name: LAYOUT, ...size })
  file.layout = LAYOUT

  const stats: PPTXExportStats = { editable: 0, fallback: 0, skipped: 0, fallbackReasons: {} }
  const { fallbackScale = 2, context } = options
  const rasterize = options.rasterize ?? makeIsolatedRasterize(graph, context)
  for (const root of roots) {
    const slide = file.addSlide()
    const place = placement(graph, root, size)
    await fillSlide({ ...place, slide, rasterize, fallbackScale, stats }, root)
  }

  const bytes = (await file.write({ outputType: 'arraybuffer' })) as ArrayBuffer
  options.onStats?.(stats)
  return new Uint8Array(bytes)
}
