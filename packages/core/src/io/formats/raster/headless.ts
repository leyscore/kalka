import type { CanvasKit } from 'canvaskit-wasm'

import type { Size } from '@kalka/scene-graph/primitives'

import { SkiaRenderer } from '#core/canvas'
import { filePathOfURL } from '#core/canvaskit'
import type { LayersOfPage } from '#core/document-refs'

import {
  renderNodesToImage,
  renderThumbnail,
  type LayerImage,
  type ThumbnailSubject
} from './render'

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

const startRenderer = once(async (): Promise<SkiaRenderer> => {
  const ck = await initCanvasKit()
  // Exports draw on surfaces of their own; the renderer only needs one to exist.
  const spare = ck.MakeSurface(1, 1)
  if (!spare) throw new Error('Failed to create CanvasKit surface')
  const renderer = Object.assign(new SkiaRenderer(ck, spare), { dpr: 1 })
  await renderer.loadFonts()
  return renderer
})

/** The renderer with no picture left from the last document, whose layers can share ids. */
async function freshRenderer(): Promise<SkiaRenderer> {
  const renderer = await startRenderer()
  renderer.invalidateAllPictures()
  return renderer
}

/** Some layers of a page as an image file, a PNG at the page's own scale unless asked otherwise. */
export async function headlessRenderNodes(
  layers: LayersOfPage,
  { scale = 1, format = 'PNG', ...image }: Partial<LayerImage> = {}
) {
  const renderer = await freshRenderer()
  await renderer.prepareForExport(layers.graph, layers.pageId, layers.nodeIds)
  return renderNodesToImage(renderer, layers, { ...image, scale, format })
}

/** `renderThumbnail` for a process without a renderer of its own. */
export async function headlessRenderThumbnail(subject: ThumbnailSubject, within: Size) {
  return renderThumbnail(await freshRenderer(), subject, within)
}
