import type { CanvasKit } from 'canvaskit-wasm'

import type { SceneGraph } from '@kalka/scene-graph'

import { SkiaRenderer } from '#core/canvas'
import { filePathOfURL } from '#core/canvaskit'

import type { ExportFormat } from './draw'
import { renderNodesToImage, renderThumbnail } from './render'

interface HeadlessEngine {
  ck: CanvasKit
  renderer: SkiaRenderer
}

/** `load`'s result from the first call on; a load that fails is tried again by the next call. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null
  return () => {
    loading ??= load().catch((error: unknown) => {
      loading = null
      throw error
    })
    return loading
  }
}

/** CanvasKit from its own package, for a process without the app's copy. */
export const initCanvasKit = once(async (): Promise<CanvasKit> => {
  const { default: load } = await import('canvaskit-wasm/full')
  const entry = import.meta.resolve('canvaskit-wasm/full')
  return load({ locateFile: (file) => filePathOfURL(new URL(file, entry)) })
})

const startEngine = once(async (): Promise<HeadlessEngine> => {
  const ck = await initCanvasKit()
  // Exports draw on surfaces of their own; the renderer only needs one to exist.
  const surface = ck.MakeSurface(1, 1)
  if (!surface) throw new Error('Failed to create CanvasKit surface')
  const renderer = new SkiaRenderer(ck, surface)
  renderer.dpr = 1
  await renderer.loadFonts()
  return { ck, renderer }
})

/** The engine with no picture left from the last document, whose layers can share ids. */
async function freshEngine(): Promise<HeadlessEngine> {
  const engine = await startEngine()
  engine.renderer.invalidateAllPictures()
  return engine
}

export interface HeadlessRenderOptions {
  scale?: number
  format?: ExportFormat
  quality?: number
  trimTransparent?: boolean
}

export async function headlessRenderNodes(
  graph: SceneGraph,
  pageId: string,
  nodeIds: string[],
  { scale = 1, format = 'PNG', ...options }: HeadlessRenderOptions = {}
): Promise<Uint8Array | null> {
  const { ck, renderer } = await freshEngine()
  await renderer.prepareForExport(graph, pageId, nodeIds)
  const image = { ...options, scale, format }
  return renderNodesToImage(ck, renderer, graph, pageId, nodeIds, image)
}

export async function headlessRenderThumbnail(
  graph: SceneGraph,
  pageId: string,
  width: number,
  height: number
): Promise<Uint8Array | null> {
  const { ck, renderer } = await freshEngine()
  return renderThumbnail(ck, renderer, graph, pageId, width, height)
}
