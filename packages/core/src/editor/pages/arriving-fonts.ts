import { delay } from 'es-toolkit/promise'

import type { SceneGraph } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { loadLayerFonts } from './fonts'
import type { PreparePageOptions } from './loading'

type FontOptions = Pick<PreparePageOptions, 'onProgress' | 'signal'>

/**
 * How long a page that shows its first artboards waits for their fonts: enough for those on this
 * computer. One that is still being downloaded, or cannot be, takes its place when it arrives.
 */
const FONT_GRACE_MS = 400

/**
 * The fonts on their way to each document, and until when its page may wait for them. Kept by
 * document, as one is opened by an editor of its own before the editor that shows it.
 */
const arriving = new WeakMap<SceneGraph, { fonts: Promise<void>; waitUntil: number }>()

/**
 * Loads the fonts of layers that are shown meanwhile, after those asked for before, so that a
 * face several of them need is downloaded once. A failure leaves the text the font it has.
 */
export function bringFonts(
  ctx: EditorContext,
  pageName: string,
  layerIds: string[],
  options: FontOptions = {}
): void {
  const { graph } = ctx
  const before = arriving.get(graph)
  const load = async () => {
    if (graph === ctx.graph) await loadLayerFonts(ctx, pageName, layerIds, options)
  }
  const fonts = (before?.fonts ?? Promise.resolve()).then(load).catch((error: unknown) => {
    if (!options.signal?.aborted) console.warn('[Fonts] Could not load them all', error)
  })
  arriving.set(graph, { fonts, waitUntil: before?.waitUntil ?? performance.now() + FONT_GRACE_MS })
}

/** Waits for the fonts on their way to a document. */
export async function fontsArrived(graph: SceneGraph): Promise<void> {
  await arriving.get(graph)?.fonts
}

/** Loads the first artboards' fonts, and waits for them no longer than the document may. */
export async function bringFirstFonts(
  ctx: EditorContext,
  pageName: string,
  layerIds: string[],
  { onProgress, signal }: FontOptions
): Promise<void> {
  const { graph } = ctx
  let isWaiting = true
  bringFonts(ctx, pageName, layerIds, {
    signal,
    onProgress: (step) => {
      if (isWaiting) onProgress?.(step)
    }
  })
  const left = (arriving.get(graph)?.waitUntil ?? 0) - performance.now()
  await Promise.race([fontsArrived(graph), delay(Math.max(0, left))])
  isWaiting = false
}
