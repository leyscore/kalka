import { computeContentBounds } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { safeFileName } from '../bundle'
import { deliverFile } from '../deliver'
import { pageOf } from '../dom-raster'
import { isChromium } from '../in-page'
import { frameEncoder } from './encode'
import { VIDEO_FILES, videoSize, type VideoFormat } from './formats'
import { withFrames } from './frames'

/** Whether this browser can draw a page frame by frame. */
export const canMakeVideos = isChromium

export interface VideoRequest {
  graph: SceneGraph
  /** The frame to film. */
  nodeId: string
  format: VideoFormat
  /** Frames a second. */
  rate: number
  scale: number
  /** Milliseconds. */
  length: number
  signal?: AbortSignal
  /** Told the share done, from 0 to 1. */
  onProgress?: (share: number) => void
}

/** Films a frame's animations into a video file; null when this browser cannot make it. */
export async function makeVideo(request: VideoRequest): Promise<Uint8Array<ArrayBuffer> | null> {
  const { graph, nodeId, format, rate, scale, length, signal, onProgress } = request
  const frame = graph.getNode(nodeId)
  const page = canMakeVideos() ? await pageOf({ graph, nodeIds: [nodeId] }, scale, true) : null
  const drawn = computeContentBounds(graph, [nodeId])
  if (!(frame && page && drawn)) return null
  // The page holds what the frame draws outside itself, such as a layer waiting to slide in.
  const { x, y } = graph.getAbsolutePosition(nodeId)
  const { width, height } = frame
  const part = { x: x - drawn.minX, y: y - drawn.minY, width, height }
  return withFrames(page, part, async (draw) => {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, videoSize(frame, scale))
    // A GIF reads every frame back.
    const context = canvas.getContext('2d', { willReadFrequently: format === 'gif' })
    const encoder = context && (await frameEncoder(format, { canvas, context, rate }))
    if (!encoder) return null
    const frames = Math.max(1, Math.round((length / 1000) * rate))
    try {
      for (let index = 0; index < frames; index += 1) {
        signal?.throwIfAborted()
        await draw((index * 1000) / rate, context)
        await encoder.add(index)
        onProgress?.((index + 1) / frames)
      }
      return await encoder.finish()
    } catch (error) {
      await encoder.cancel()
      throw error
    }
  })
}

/** Films a frame and saves the file where the person chooses; null when it cannot be made. */
export async function exportVideo(request: VideoRequest): Promise<boolean | null> {
  const content = await makeVideo(request)
  if (!content) return null
  const type = VIDEO_FILES[request.format]
  const name = request.graph.getNode(request.nodeId)?.name ?? 'Video'
  return deliverFile({ name: safeFileName(`${name}.${type.extension}`), type, content })
}
