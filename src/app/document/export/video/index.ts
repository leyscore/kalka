import { computeContentBounds } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { safeFileName } from '../bundle'
import { deliverFile } from '../deliver'
import { pageOf } from '../dom-raster'
import { isChromium } from '../in-page'
import { frameEncoder } from './encode'
import { VIDEO_FILES, videoSize, type VideoFormat } from './formats'
import { withFrames, type DrawFrame } from './frames'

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

/** Lays a frame out to be drawn at any time; null when this browser cannot. */
async function filmed<T>(
  { graph, nodeId, scale }: Pick<VideoRequest, 'graph' | 'nodeId' | 'scale'>,
  use: (draw: DrawFrame, canvasSize: Size) => Promise<T>
): Promise<T | null> {
  const frame = graph.getNode(nodeId)
  const page = canMakeVideos() ? await pageOf({ graph, nodeIds: [nodeId] }, scale, true) : null
  const drawn = computeContentBounds(graph, [nodeId])
  if (!(frame && page && drawn)) return null
  // The page holds what the frame draws outside itself, such as a layer waiting to slide in.
  const { x, y } = graph.getAbsolutePosition(nodeId)
  const { width, height } = frame
  const part = { x: x - drawn.minX, y: y - drawn.minY, width, height }
  return withFrames(page, part, (draw) => use(draw, videoSize(frame, scale)))
}

/** Films a frame's animations into a video file; null when this browser cannot make it. */
export async function makeVideo(request: VideoRequest): Promise<Uint8Array<ArrayBuffer> | null> {
  const { format, rate, length, signal, onProgress } = request
  return filmed(request, async (draw, size) => {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, size)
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

/** Plays a frame in `canvas` over and over, as its video will be, until `signal` stops it. */
export async function previewVideo(
  request: Pick<VideoRequest, 'graph' | 'nodeId' | 'scale'>,
  canvas: HTMLCanvasElement,
  { length, signal }: { length: () => number; signal: AbortSignal }
): Promise<void> {
  await filmed(request, async (draw, size) => {
    const context = canvas.getContext('2d')
    if (!context) return
    Object.assign(canvas, size)
    const start = performance.now()
    while (!signal.aborted) {
      await draw((performance.now() - start) % length(), context)
      await new Promise(requestAnimationFrame)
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
