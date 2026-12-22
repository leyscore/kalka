import type { SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import type { LayersOfPage } from '#core/document-refs'

import { placerFor, sizeOf } from './placement'
import { makeIsolatedRasterize } from './rasterize'
import { SlideWriter, type Deck } from './slide'
import type { PPTXExportOptions } from './types'

/** PowerPoint's widescreen width, and the width of a slide taller than it is wide, in inches. */
const WIDE = 13.333
const TALL = 7.5

const LAYOUT = 'SCENE'

/** Every slide's size in inches: PowerPoint has one for the whole file, so the first sets it. */
function slideSize(first: SceneNode): Size {
  const { width, height } = sizeOf(first)
  const across = width >= height ? WIDE : TALL
  return { width: across, height: across * (height / width) }
}

/**
 * A PowerPoint file with a slide per layer given, null when none is visible. Text, boxes,
 * ellipses, lines, and images become PowerPoint's own elements, which people can edit; whatever
 * it has no element for is a picture. Sizes are converted exactly, at 96 pixels or 72 points to
 * the inch.
 */
export async function renderNodesToPPTX(
  { graph, nodeIds }: Omit<LayersOfPage, 'pageId'>,
  { context, fallbackScale: pictureScale = 2, ...options }: PPTXExportOptions = {}
): Promise<Uint8Array | null> {
  const frames = nodeIds.flatMap((id) => graph.getNode(id) ?? []).filter(({ visible }) => visible)
  const first = frames.at(0)
  if (!first) return null

  const { default: Presentation } = await import('pptxgenjs')
  const file = new Presentation()
  const size = slideSize(first)
  file.defineLayout({ name: LAYOUT, ...size })
  file.layout = LAYOUT

  const deck: Deck = {
    graph,
    pictureScale,
    rasterize: options.rasterize ?? makeIsolatedRasterize(graph, context),
    stats: { editable: 0, fallback: 0, skipped: 0, fallbackReasons: {} }
  }
  for (const frame of frames)
    await new SlideWriter(deck, file.addSlide(), placerFor(graph, frame, size)).write(frame)

  const bytes = (await file.write({ outputType: 'arraybuffer' })) as ArrayBuffer
  options.onStats?.(deck.stats)
  return new Uint8Array(bytes)
}
