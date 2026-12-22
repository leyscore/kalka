import { promiseTimeout } from '@vueuse/core'

import {
  comparePNGs,
  computeContentBounds,
  createCanvasKitRasterCodec,
  renderRegionToImage
} from '@kalka/core/io/formats/raster'
import type { SceneGraph } from '@kalka/scene-graph'
import type { VisualBounds } from '@kalka/scene-graph/geometry'

import { shrinkingScale } from '@/app/ai/attachment/image/scale'
import type { EditorStore } from '@/app/editor/active-store'
import type { ChangePreviewSize } from '@/app/settings/preferences/store'

import type { ToolChange, ToolChangeImages } from './types'

type PreviewSize = Exclude<ChangePreviewSize, 'off'>

/** Longest stored image edge, in pixels, for each preview size. */
const MAX_EDGE: Record<PreviewSize, number> = { small: 240, medium: 480, large: 960 }

/** Context kept around the changed layers, in document units. */
const MARGIN = 16

/** The layers to picture, on their page, and how large. */
interface ChangedLayers extends Pick<ToolChange, 'pageId' | 'nodeIds'> {
  size: PreviewSize
}

/** The box around the changed layers in both states, with some context, or null when it is empty. */
function changedBounds(graphs: SceneGraph[], nodeIds: string[]): VisualBounds | null {
  const boxes = graphs.flatMap((graph) => {
    const present = nodeIds.filter((id) => graph.getNode(id))
    return (present.length > 0 && computeContentBounds(graph, present)) || []
  })
  if (boxes.length === 0) return null
  return {
    minX: Math.min(...boxes.map(({ minX }) => minX)) - MARGIN,
    minY: Math.min(...boxes.map(({ minY }) => minY)) - MARGIN,
    maxX: Math.max(...boxes.map(({ maxX }) => maxX)) + MARGIN,
    maxY: Math.max(...boxes.map(({ maxY }) => maxY)) + MARGIN
  }
}

const png = (bytes: Uint8Array | null | undefined): Blob | null =>
  bytes ? new Blob([new Uint8Array(bytes)], { type: 'image/png' }) : null

/**
 * Pictures the layers before and after, in the same frame and at the same scale, so that the two
 * can be laid over each other, and marks the pixels that differ.
 */
export async function renderToolChangeImages(
  store: EditorStore,
  graphs: Record<'before' | 'after', SceneGraph>,
  { pageId, nodeIds, size }: ChangedLayers
): Promise<ToolChangeImages | null> {
  // Let the tool result reach the model before rendering.
  await promiseTimeout(0)
  const bounds = changedBounds([graphs.before, graphs.after], nodeIds)
  const renderer = bounds && (await store.loadCanvasKit())
  if (!renderer) return null
  const { ck, pageColor } = renderer
  const { minX, minY, maxX, maxY } = bounds
  const scale = shrinkingScale({ width: maxX - minX, height: maxY - minY }, MAX_EDGE[size])
  const render = (graph: SceneGraph) =>
    renderRegionToImage(ck, { graph, pageId, bounds, scale }, pageColor)
  const [before, after] = await Promise.all([render(graphs.before), render(graphs.after)])
  const difference =
    before && after ? comparePNGs(createCanvasKitRasterCodec(ck), before, after) : null
  return {
    before: png(before),
    after: png(after),
    highlight: png(difference?.mask),
    width: difference?.width ?? 0,
    height: difference?.height ?? 0,
    changedRatio: difference ? difference.changedPixels / (difference.width * difference.height) : 0
  }
}
