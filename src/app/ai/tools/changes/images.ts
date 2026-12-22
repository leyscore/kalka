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

import type { ToolChangeImages } from './types'

type PreviewSize = Exclude<ChangePreviewSize, 'off'>

/** Longest stored image edge, in pixels, for each preview size. */
const MAX_EDGE: Record<PreviewSize, number> = { small: 240, medium: 480, large: 960 }

/** Context kept around the changed layers, in document units. */
const MARGIN = 16

interface ChangedRegion {
  beforeGraph: SceneGraph
  afterGraph: SceneGraph
  pageId: string
  nodeIds: string[]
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

function png(bytes: Uint8Array | null | undefined): Blob | null {
  return bytes ? new Blob([new Uint8Array(bytes)], { type: 'image/png' }) : null
}

/**
 * Renders the changed region in both states at the same bounds and scale, and highlights the
 * pixels that differ. Runs after the tool returns so the model never waits for it.
 */
export async function renderToolChangeImages(
  store: EditorStore,
  { beforeGraph, afterGraph, pageId, nodeIds, size }: ChangedRegion
): Promise<ToolChangeImages | null> {
  // Let the tool result reach the model before rendering.
  await promiseTimeout(0)
  const bounds = changedBounds([beforeGraph, afterGraph], nodeIds)
  const renderer = bounds && (await store.loadCanvasKit())
  if (!renderer) return null
  const { ck, pageColor } = renderer
  const { minX, minY, maxX, maxY } = bounds
  const scale = shrinkingScale({ width: maxX - minX, height: maxY - minY }, MAX_EDGE[size])
  const render = (graph: SceneGraph) =>
    renderRegionToImage(ck, graph, pageId, bounds, scale, { pageColor })
  const [before, after] = await Promise.all([render(beforeGraph), render(afterGraph)])
  const difference =
    before && after ? comparePNGs(createCanvasKitRasterCodec(ck), before, after) : null
  return {
    before: png(before),
    after: png(after),
    highlight: png(difference?.mask),
    width: difference?.width ?? 0,
    height: difference?.height ?? 0,
    changedRatio: difference ? difference.changedPixels / difference.totalPixels : 0
  }
}
